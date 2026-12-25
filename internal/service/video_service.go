package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/steven/vaultflix/internal/model"
	"github.com/steven/vaultflix/internal/repository"
)

type VideoService struct {
	videoRepo   repository.VideoRepository
	files       mediaFileResolver
	tagRepo     repository.TagRepository
	minioSvc    MinIOClient
	favoriteSvc FavoriteService
	historySvc  WatchHistoryService
	storyboards videoStoryboards
}

// videoStoryboards is what VideoService needs of Storyboards (implemented by
// *StoryboardService).
type videoStoryboards interface {
	// View returns the Video's Storyboard with a URL per sprite, or
	// model.ErrNotFound (wrapped) when it has none.
	View(ctx context.Context, videoID string) (*model.StoryboardView, error)
	// Lookup returns the Video's Storyboard record, or model.ErrNotFound
	// (wrapped) when it has none.
	Lookup(ctx context.Context, videoID string) (*model.Storyboard, error)
	// RemoveSprites deletes the Storyboard's sprites from storage, best effort.
	RemoveSprites(ctx context.Context, sb *model.Storyboard)
}

func NewVideoService(videoRepo repository.VideoRepository, files mediaFileResolver, tagRepo repository.TagRepository, minioSvc MinIOClient) *VideoService {
	return &VideoService{
		videoRepo: videoRepo,
		files:     files,
		tagRepo:   tagRepo,
		minioSvc:  minioSvc,
	}
}

// SetStoryboards injects the Storyboards a Video detail carries and a deleted
// Video takes with it. Without it Videos are served without a Storyboard.
func (s *VideoService) SetStoryboards(storyboards videoStoryboards) {
	s.storyboards = storyboards
}

// storyboardView returns the Storyboard to show for a Video, or nil when it
// has none or it cannot be read: the Video still plays, without scrub previews.
func (s *VideoService) storyboardView(ctx context.Context, videoID string) *model.StoryboardView {
	if s.storyboards == nil {
		return nil
	}
	view, err := s.storyboards.View(ctx, videoID)
	if err != nil {
		if !errors.Is(err, model.ErrNotFound) {
			slog.Warn("failed to load storyboard", "video_id", videoID, "error", err)
		}
		return nil
	}
	return view
}

// storyboardToRemove returns the Storyboard whose sprites must go when the
// Video is deleted, or nil when there is none (or it cannot be read: the
// sprites are then left behind, as any other best-effort cleanup).
func (s *VideoService) storyboardToRemove(ctx context.Context, videoID string) *model.Storyboard {
	if s.storyboards == nil {
		return nil
	}
	sb, err := s.storyboards.Lookup(ctx, videoID)
	if err != nil {
		if !errors.Is(err, model.ErrNotFound) {
			slog.Error("failed to look up storyboard for deletion, orphan sprites may remain", "video_id", videoID, "error", err)
		}
		return nil
	}
	return sb
}

// SetUserServices injects optional user-interaction services for enriching video detail.
// Called after all services are created to avoid circular dependency.
func (s *VideoService) SetUserServices(favoriteSvc FavoriteService, historySvc WatchHistoryService) {
	s.favoriteSvc = favoriteSvc
	s.historySvc = historySvc
}

func (s *VideoService) List(ctx context.Context, filter model.VideoFilter) ([]model.VideoWithTags, int64, error) {
	videos, total, err := s.videoRepo.List(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list videos: %w", err)
	}

	if len(videos) == 0 {
		return []model.VideoWithTags{}, total, nil
	}

	videoIDs := make([]string, len(videos))
	for i, v := range videos {
		videoIDs[i] = v.ID
	}

	tagMap, err := s.tagRepo.GetByVideoIDs(ctx, videoIDs)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to batch load tags: %w", err)
	}

	result := make([]model.VideoWithTags, len(videos))
	for i, v := range videos {
		tags := tagMap[v.ID]
		if tags == nil {
			tags = []model.Tag{}
		}

		var thumbnailURL string
		if v.ThumbnailKey != "" {
			url, err := s.minioSvc.GenerateThumbnailPresignedURL(ctx, v.ThumbnailKey, 0)
			if err != nil {
				slog.Warn("failed to generate thumbnail url for list",
					"video_id", v.ID,
					"error", err,
				)
			} else {
				thumbnailURL = url
			}
		}

		var previewURL string
		if v.PreviewKey != "" {
			url, err := s.minioSvc.GeneratePreviewPresignedURL(ctx, v.PreviewKey, 0)
			if err != nil {
				slog.Warn("failed to generate preview url for list",
					"video_id", v.ID,
					"error", err,
				)
			} else {
				previewURL = url
			}
		}

		result[i] = model.VideoWithTags{
			Video:        v,
			Tags:         tags,
			ThumbnailURL: thumbnailURL,
			PreviewURL:   previewURL,
		}
	}

	return result, total, nil
}

func (s *VideoService) GetByID(ctx context.Context, id string, userID string) (*model.VideoDetail, error) {
	video, err := s.videoRepo.GetByID(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("failed to get video %s: %w", id, err)
	}

	tags, err := s.tagRepo.GetByVideoID(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("failed to get tags for video %s: %w", id, err)
	}

	streamURL := fmt.Sprintf("/api/videos/%s/stream", id)

	var thumbnailURL string
	if video.ThumbnailKey != "" {
		thumbnailURL, err = s.minioSvc.GenerateThumbnailPresignedURL(ctx, video.ThumbnailKey, 0)
		if err != nil {
			slog.Warn("failed to generate thumbnail url",
				"video_id", id,
				"error", err,
			)
		}
	}

	var previewURL string
	if video.PreviewKey != "" {
		previewURL, err = s.minioSvc.GeneratePreviewPresignedURL(ctx, video.PreviewKey, 0)
		if err != nil {
			slog.Warn("failed to generate preview url",
				"video_id", id,
				"error", err,
			)
		}
	}

	detail := &model.VideoDetail{
		VideoWithTags: model.VideoWithTags{
			Video:        *video,
			Tags:         tags,
			ThumbnailURL: thumbnailURL,
			PreviewURL:   previewURL,
		},
		StreamURL:  streamURL,
		PlayMode:   videoPlayMode(video),
		Storyboard: s.storyboardView(ctx, id),
	}

	// Enrich with user-specific data if services are available and userID is provided
	if userID != "" && s.favoriteSvc != nil {
		favorited, err := s.favoriteSvc.IsFavorited(ctx, userID, id)
		if err != nil {
			slog.Warn("failed to check favorite status",
				"video_id", id,
				"user_id", userID,
				"error", err,
			)
		} else {
			detail.IsFavorited = favorited
		}
	}

	if userID != "" && s.historySvc != nil {
		progress, err := s.historySvc.GetProgress(ctx, userID, id)
		if err != nil {
			slog.Warn("failed to get watch progress",
				"video_id", id,
				"user_id", userID,
				"error", err,
			)
		} else {
			detail.ProgressSeconds = progress
		}
	}

	return detail, nil
}

func (s *VideoService) Update(ctx context.Context, id string, input model.UpdateVideoInput) (*model.Video, error) {
	if err := s.videoRepo.Update(ctx, id, input); err != nil {
		return nil, fmt.Errorf("failed to update video %s: %w", id, err)
	}

	video, err := s.videoRepo.GetByID(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("failed to get updated video %s: %w", id, err)
	}

	return video, nil
}

func (s *VideoService) Delete(ctx context.Context, id string) error {
	video, err := s.videoRepo.GetByID(ctx, id)
	if err != nil {
		return fmt.Errorf("failed to get video for deletion %s: %w", id, err)
	}

	// The Storyboard record goes with the Video row, so read it first.
	storyboard := s.storyboardToRemove(ctx, id)

	// Delete DB record first to avoid orphan DB data if MinIO fails
	if err := s.videoRepo.Delete(ctx, id); err != nil {
		return fmt.Errorf("failed to delete video record %s: %w", id, err)
	}
	if storyboard != nil {
		s.storyboards.RemoveSprites(ctx, storyboard)
	}

	// Best-effort MinIO cleanup: log errors but don't fail the operation
	if video.ThumbnailKey != "" {
		if err := s.minioSvc.DeleteThumbnail(ctx, video.ThumbnailKey); err != nil {
			slog.Error("failed to delete thumbnail from minio, orphan object may remain",
				"video_id", id,
				"thumbnail_key", video.ThumbnailKey,
				"error", err,
			)
		}
	}

	if video.PreviewKey != "" {
		if err := s.minioSvc.DeletePreview(ctx, video.PreviewKey); err != nil {
			slog.Error("failed to delete preview from minio, orphan object may remain",
				"video_id", id,
				"preview_key", video.PreviewKey,
				"error", err,
			)
		}
	}

	return nil
}
