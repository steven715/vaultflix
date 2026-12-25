package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/steven/vaultflix/internal/model"
)

const queryGetStoryboard = `
	SELECT interval_seconds, frame_width, frame_height, sprite_columns, sprite_rows, frame_count, created_at
	FROM video_storyboards
	WHERE video_id = $1
`

const queryUpsertStoryboard = `
	INSERT INTO video_storyboards (video_id, interval_seconds, frame_width, frame_height, sprite_columns, sprite_rows, frame_count)
	VALUES ($1, $2, $3, $4, $5, $6, $7)
	ON CONFLICT (video_id) DO UPDATE SET
		interval_seconds = EXCLUDED.interval_seconds,
		frame_width = EXCLUDED.frame_width,
		frame_height = EXCLUDED.frame_height,
		sprite_columns = EXCLUDED.sprite_columns,
		sprite_rows = EXCLUDED.sprite_rows,
		frame_count = EXCLUDED.frame_count,
		created_at = NOW()
`

const queryListMissingStoryboards = `
	SELECT ` + videoColumns + `
	FROM videos v
	LEFT JOIN video_storyboards s ON s.video_id = v.id
	WHERE s.video_id IS NULL
	  AND v.source_id IS NOT NULL AND v.file_path IS NOT NULL
	ORDER BY v.created_at ASC
`

// StoryboardRepository records which Videos have a Storyboard and how it is
// laid out; the sprite images themselves are in object storage.
type StoryboardRepository interface {
	// Get returns a Video's Storyboard, or model.ErrNotFound when it has none.
	Get(ctx context.Context, videoID string) (*model.Storyboard, error)
	// Upsert records sb, replacing the Video's earlier Storyboard if any.
	Upsert(ctx context.Context, sb *model.Storyboard) error
	// ListVideosMissing returns every Video that has a file but no
	// Storyboard, oldest first.
	ListVideosMissing(ctx context.Context) ([]model.Video, error)
}

type storyboardRepository struct {
	pool *pgxpool.Pool
}

// NewStoryboardRepository creates a StoryboardRepository.
func NewStoryboardRepository(pool *pgxpool.Pool) StoryboardRepository {
	return &storyboardRepository{pool: pool}
}

func (r *storyboardRepository) Get(ctx context.Context, videoID string) (*model.Storyboard, error) {
	sb := &model.Storyboard{VideoID: videoID}
	err := r.pool.QueryRow(ctx, queryGetStoryboard, videoID).Scan(
		&sb.IntervalSeconds, &sb.FrameWidth, &sb.FrameHeight, &sb.Columns, &sb.Rows, &sb.FrameCount, &sb.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, model.ErrNotFound
		}
		return nil, fmt.Errorf("failed to get storyboard of video %s: %w", videoID, err)
	}
	return sb, nil
}

func (r *storyboardRepository) Upsert(ctx context.Context, sb *model.Storyboard) error {
	_, err := r.pool.Exec(ctx, queryUpsertStoryboard,
		sb.VideoID, sb.IntervalSeconds, sb.FrameWidth, sb.FrameHeight, sb.Columns, sb.Rows, sb.FrameCount)
	if err != nil {
		return fmt.Errorf("failed to upsert storyboard of video %s: %w", sb.VideoID, err)
	}
	return nil
}

func (r *storyboardRepository) ListVideosMissing(ctx context.Context) ([]model.Video, error) {
	rows, err := r.pool.Query(ctx, queryListMissingStoryboards)
	if err != nil {
		return nil, fmt.Errorf("failed to list videos missing storyboards: %w", err)
	}
	videos, err := collectVideos(rows)
	if err != nil {
		return nil, fmt.Errorf("failed to list videos missing storyboards: %w", err)
	}
	return videos, nil
}
