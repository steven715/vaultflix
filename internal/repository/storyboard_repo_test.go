package repository

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/google/uuid"

	"github.com/steven/vaultflix/internal/model"
)

func storyboardFixture(t *testing.T) (StoryboardRepository, VideoRepository, string) {
	t.Helper()
	pool := openTestPool(t)
	videos := NewVideoRepository(pool)
	id := seedFullVideo(t, videos, NewMediaSourceRepository(pool), nil)
	return NewStoryboardRepository(pool), videos, id
}

func TestStoryboardRepository_Get_NotFound(t *testing.T) {
	repo, _, id := storyboardFixture(t)
	if _, err := repo.Get(context.Background(), id); !errors.Is(err, model.ErrNotFound) {
		t.Errorf("Get of a Video without a Storyboard: got %v, want ErrNotFound", err)
	}
	if _, err := repo.Get(context.Background(), uuid.NewString()); !errors.Is(err, model.ErrNotFound) {
		t.Errorf("Get of an unknown Video: got %v, want ErrNotFound", err)
	}
}

func TestStoryboardRepository_Upsert_StoresAndReplaces(t *testing.T) {
	repo, _, id := storyboardFixture(t)
	ctx := context.Background()

	first := &model.Storyboard{VideoID: id, IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: 748}
	if err := repo.Upsert(ctx, first); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	got, err := repo.Get(ctx, id)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got.CreatedAt.IsZero() {
		t.Error("CreatedAt not set")
	}
	got.CreatedAt = first.CreatedAt
	if !reflect.DeepEqual(got, first) {
		t.Errorf("got %+v, want %+v", got, first)
	}

	second := &model.Storyboard{VideoID: id, IntervalSeconds: 5, FrameWidth: 120, FrameHeight: 68, Columns: 8, Rows: 6, FrameCount: 12}
	if err := repo.Upsert(ctx, second); err != nil {
		t.Fatalf("second Upsert: %v", err)
	}
	got, err = repo.Get(ctx, id)
	if err != nil {
		t.Fatalf("Get after replace: %v", err)
	}
	got.CreatedAt = second.CreatedAt
	if !reflect.DeepEqual(got, second) {
		t.Errorf("after replace got %+v, want %+v", got, second)
	}
}

func TestStoryboardRepository_Upsert_UnknownVideo(t *testing.T) {
	repo, _, _ := storyboardFixture(t)
	err := repo.Upsert(context.Background(), &model.Storyboard{VideoID: uuid.NewString(), IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: 1})
	if err == nil {
		t.Error("Upsert for a Video that does not exist succeeded")
	}
}

// Deleting a Video takes its Storyboard record with it.
func TestStoryboardRepository_DeletedWithItsVideo(t *testing.T) {
	pool := openTestPool(t)
	videos, repo := NewVideoRepository(pool), NewStoryboardRepository(pool)
	ctx := context.Background()
	source := seedMediaSource(t, NewMediaSourceRepository(pool))
	path := "gone.mkv"
	v := &model.Video{ID: uuid.NewString(), Title: "vfrowtest gone", ThumbnailKey: "t.jpg", MimeType: "video/x-matroska", OriginalFilename: "gone.mkv", SourceID: &source, FilePath: &path}
	if err := videos.Create(ctx, v); err != nil {
		t.Fatalf("create video: %v", err)
	}
	if err := repo.Upsert(ctx, &model.Storyboard{VideoID: v.ID, IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: 3}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	if err := videos.Delete(ctx, v.ID); err != nil {
		t.Fatalf("delete video: %v", err)
	}
	if _, err := repo.Get(ctx, v.ID); !errors.Is(err, model.ErrNotFound) {
		t.Errorf("Storyboard survived its Video: %v", err)
	}
}

func seedMediaSource(t *testing.T, sources MediaSourceRepository) string {
	t.Helper()
	tag := uuid.NewString()[:8]
	source := &model.MediaSource{Label: "rowtest " + tag, MountPath: "/mnt/host/rowtest-" + tag}
	if err := sources.Create(context.Background(), source); err != nil {
		t.Fatalf("create media source: %v", err)
	}
	t.Cleanup(func() {
		if err := sources.Delete(context.Background(), source.ID); err != nil {
			t.Errorf("cleanup media source %s: %v", source.ID, err)
		}
	})
	return source.ID
}

func findVideo(videos []model.Video, id string) *model.Video {
	for i := range videos {
		if videos[i].ID == id {
			return &videos[i]
		}
	}
	return nil
}

func TestStoryboardRepository_ListVideosMissing(t *testing.T) {
	repo, videos, id := storyboardFixture(t)
	ctx := context.Background()

	want, err := videos.GetByID(ctx, id)
	if err != nil {
		t.Fatalf("GetByID: %v", err)
	}
	missing, err := repo.ListVideosMissing(ctx)
	if err != nil {
		t.Fatalf("ListVideosMissing: %v", err)
	}
	got := findVideo(missing, id)
	if got == nil {
		t.Fatal("a Video without a Storyboard is not listed")
	}
	normalizeTimes(want)
	normalizeTimes(got)
	if !reflect.DeepEqual(got, want) {
		t.Errorf("listed a partial row\n got: %+v\nwant: %+v", *got, *want)
	}

	if err := repo.Upsert(ctx, &model.Storyboard{VideoID: id, IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: 12}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	missing, err = repo.ListVideosMissing(ctx)
	if err != nil {
		t.Fatalf("ListVideosMissing: %v", err)
	}
	if findVideo(missing, id) != nil {
		t.Error("a Video with a Storyboard is still listed")
	}
}
