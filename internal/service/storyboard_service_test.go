package service

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/steven/vaultflix/internal/mock"
	"github.com/steven/vaultflix/internal/model"
)

// fakeStoryboardMedia stands in for MediaProcessor: it "stores" sprites by
// remembering which Videos have them.
type fakeStoryboardMedia struct {
	frames  int
	makeErr error
	signErr error
	stored  map[string]bool
	made    []model.MediaFile
}

func (m *fakeStoryboardMedia) MakeStoryboard(_ context.Context, f model.MediaFile) (*model.Storyboard, error) {
	m.made = append(m.made, f)
	if m.makeErr != nil {
		return nil, m.makeErr
	}
	if m.stored == nil {
		m.stored = map[string]bool{}
	}
	m.stored[f.VideoID] = true
	return &model.Storyboard{VideoID: f.VideoID, IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: m.frames}, nil
}

func (m *fakeStoryboardMedia) StoryboardSpriteURLs(_ context.Context, sb *model.Storyboard) ([]string, error) {
	if m.signErr != nil {
		return nil, m.signErr
	}
	urls := make([]string, sb.SpriteCount())
	for i := range urls {
		urls[i] = "/minio/" + storyboardSpriteKey(sb.VideoID, i)
	}
	return urls, nil
}

func (m *fakeStoryboardMedia) RemoveStoryboard(_ context.Context, sb *model.Storyboard) {
	delete(m.stored, sb.VideoID)
}

func TestStoryboardService_Build_RecordsWhatWasStored(t *testing.T) {
	repo, media := &mock.StoryboardRepository{}, &fakeStoryboardMedia{frames: 205}
	svc := NewStoryboardService(repo, media)

	err := svc.Build(context.Background(), &model.Video{ID: "v1", DurationSeconds: 2050}, "/mnt/host/D/a.mkv")
	if err != nil {
		t.Fatalf("Build: %v", err)
	}
	if want := []model.MediaFile{{VideoID: "v1", Path: "/mnt/host/D/a.mkv", DurationSeconds: 2050}}; !reflect.DeepEqual(media.made, want) {
		t.Errorf("made from %+v, want %+v", media.made, want)
	}
	view, err := svc.View(context.Background(), "v1")
	if err != nil {
		t.Fatalf("View: %v", err)
	}
	if view.FrameCount != 205 || view.IntervalSeconds != 10 || view.FrameWidth != 160 {
		t.Errorf("view = %+v", view.Storyboard)
	}
	want := []string{"/minio/storyboards/v1/0.jpg", "/minio/storyboards/v1/1.jpg", "/minio/storyboards/v1/2.jpg"}
	if !reflect.DeepEqual(view.SpriteURLs, want) {
		t.Errorf("sprite URLs = %v, want %v", view.SpriteURLs, want)
	}
}

func TestStoryboardService_Build_FramesCannotBeRead(t *testing.T) {
	repo := &mock.StoryboardRepository{}
	svc := NewStoryboardService(repo, &fakeStoryboardMedia{makeErr: errors.New("ffmpeg exit 1")})

	if err := svc.Build(context.Background(), &model.Video{ID: "v1"}, "/x/a.mkv"); err == nil {
		t.Fatal("Build succeeded")
	}
	if _, err := svc.View(context.Background(), "v1"); !errors.Is(err, model.ErrNotFound) {
		t.Errorf("View after a failed Build: %v, want ErrNotFound", err)
	}
}

// Sprites nobody points at would never be cleaned up: deleting the Video
// finds them through the record.
func TestStoryboardService_Build_RecordFailureRemovesTheSprites(t *testing.T) {
	media := &fakeStoryboardMedia{frames: 12}
	svc := NewStoryboardService(&mock.StoryboardRepository{UpsertErr: errors.New("db down")}, media)

	if err := svc.Build(context.Background(), &model.Video{ID: "v1"}, "/x/a.mkv"); err == nil {
		t.Fatal("Build succeeded")
	}
	if media.stored["v1"] {
		t.Error("sprites left in storage without a record")
	}
}

func TestStoryboardService_View_NotFound(t *testing.T) {
	svc := NewStoryboardService(&mock.StoryboardRepository{}, &fakeStoryboardMedia{})
	if _, err := svc.View(context.Background(), "nope"); !errors.Is(err, model.ErrNotFound) {
		t.Errorf("View of a Video without a Storyboard: %v, want ErrNotFound", err)
	}
}

func TestStoryboardService_View_SigningFails(t *testing.T) {
	media := &fakeStoryboardMedia{frames: 3}
	svc := NewStoryboardService(&mock.StoryboardRepository{}, media)
	if err := svc.Build(context.Background(), &model.Video{ID: "v1"}, "/x/a.mkv"); err != nil {
		t.Fatalf("Build: %v", err)
	}
	media.signErr = errors.New("minio down")

	_, err := svc.View(context.Background(), "v1")
	if err == nil || errors.Is(err, model.ErrNotFound) {
		t.Errorf("View = %v, want a signing error that is not ErrNotFound", err)
	}
}

func TestStoryboardService_RemoveSprites(t *testing.T) {
	media := &fakeStoryboardMedia{frames: 3}
	svc := NewStoryboardService(&mock.StoryboardRepository{}, media)
	if err := svc.Build(context.Background(), &model.Video{ID: "v1"}, "/x/a.mkv"); err != nil {
		t.Fatalf("Build: %v", err)
	}
	sb, err := svc.Lookup(context.Background(), "v1")
	if err != nil {
		t.Fatalf("Lookup: %v", err)
	}

	svc.RemoveSprites(context.Background(), sb)

	if media.stored["v1"] {
		t.Error("sprites still in storage")
	}
}

func TestStoryboardService_ListVideosMissing(t *testing.T) {
	missing := []model.Video{{ID: "a"}, {ID: "b"}}
	svc := NewStoryboardService(&mock.StoryboardRepository{Missing: missing}, &fakeStoryboardMedia{})

	got, err := svc.ListVideosMissing(context.Background())
	if err != nil || !reflect.DeepEqual(got, missing) {
		t.Errorf("got %v, %v", got, err)
	}
}
