package service

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/steven/vaultflix/internal/mock"
	"github.com/steven/vaultflix/internal/model"
)

// storyboardVideoService is a VideoService whose only Video is "v1", with no
// Thumbnail or Preview, so tests see the Storyboard handling on its own.
func storyboardVideoService(storyboards videoStoryboards) (*VideoService, *[]string) {
	deleted := &[]string{}
	videos := &mock.VideoRepository{
		GetByIDFunc: func(_ context.Context, id string) (*model.Video, error) {
			if id != "v1" {
				return nil, model.ErrNotFound
			}
			return &model.Video{ID: "v1", Title: "T"}, nil
		},
		DeleteFunc: func(_ context.Context, id string) error {
			*deleted = append(*deleted, id)
			return nil
		},
	}
	tags := &mock.TagRepository{GetByVideoIDFunc: func(context.Context, string) ([]model.Tag, error) { return nil, nil }}
	svc := NewVideoService(videos, &mock.MediaFileResolver{}, tags, &mock.MinIOClient{})
	if storyboards != nil {
		svc.SetStoryboards(storyboards)
	}
	return svc, deleted
}

func sampleView() *model.StoryboardView {
	return &model.StoryboardView{
		Storyboard: model.Storyboard{VideoID: "v1", IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: 205},
		SpriteURLs: []string{"/minio/a", "/minio/b", "/minio/c"},
	}
}

func TestVideoService_GetByID_CarriesTheStoryboard(t *testing.T) {
	svc, _ := storyboardVideoService(&mock.Storyboards{Views: map[string]*model.StoryboardView{"v1": sampleView()}})

	detail, err := svc.GetByID(context.Background(), "v1", "")
	if err != nil {
		t.Fatalf("GetByID: %v", err)
	}
	if !reflect.DeepEqual(detail.Storyboard, sampleView()) {
		t.Errorf("storyboard = %+v, want %+v", detail.Storyboard, sampleView())
	}
}

// The player reads these names; a rename here breaks scrub previews silently.
func TestVideoService_GetByID_StoryboardJSONShape(t *testing.T) {
	svc, _ := storyboardVideoService(&mock.Storyboards{Views: map[string]*model.StoryboardView{"v1": sampleView()}})
	detail, err := svc.GetByID(context.Background(), "v1", "")
	if err != nil {
		t.Fatalf("GetByID: %v", err)
	}
	raw, err := json.Marshal(detail.Storyboard)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"interval_seconds":10,"frame_width":160,"frame_height":90,"columns":10,"rows":10,"frame_count":205,"sprite_urls":["/minio/a","/minio/b","/minio/c"]}`
	if string(raw) != want {
		t.Errorf("storyboard JSON = %s\nwant %s", raw, want)
	}
}

func TestVideoService_GetByID_WithoutAStoryboard(t *testing.T) {
	tests := []struct {
		name        string
		storyboards videoStoryboards
	}{
		{"the Video has none", &mock.Storyboards{}},
		{"it cannot be read", &mock.Storyboards{ViewErr: errors.New("minio down")}},
		{"Storyboards are not wired", nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, _ := storyboardVideoService(tt.storyboards)
			detail, err := svc.GetByID(context.Background(), "v1", "")
			if err != nil {
				t.Fatalf("GetByID: %v (the Video must still play)", err)
			}
			if detail.Storyboard != nil {
				t.Errorf("storyboard = %+v, want none", detail.Storyboard)
			}
			raw, err := json.Marshal(detail)
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(string(raw), "storyboard") {
				t.Errorf("detail JSON mentions a storyboard: %s", raw)
			}
		})
	}
}

func TestVideoService_Delete_RemovesTheStoryboardSprites(t *testing.T) {
	storyboards := &mock.Storyboards{Views: map[string]*model.StoryboardView{"v1": sampleView()}}
	svc, deleted := storyboardVideoService(storyboards)

	if err := svc.Delete(context.Background(), "v1"); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if !reflect.DeepEqual(*deleted, []string{"v1"}) {
		t.Errorf("deleted records %v", *deleted)
	}
	if !reflect.DeepEqual(storyboards.Removed(), []string{"v1"}) {
		t.Errorf("removed sprites of %v, want v1", storyboards.Removed())
	}
}

func TestVideoService_Delete_VideoWithoutAStoryboard(t *testing.T) {
	storyboards := &mock.Storyboards{}
	svc, deleted := storyboardVideoService(storyboards)

	if err := svc.Delete(context.Background(), "v1"); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if len(*deleted) != 1 || len(storyboards.Removed()) != 0 {
		t.Errorf("deleted %v, removed sprites of %v", *deleted, storyboards.Removed())
	}
}

// The sprites must not go while the Video stays.
func TestVideoService_Delete_RecordDeleteFailureKeepsTheSprites(t *testing.T) {
	storyboards := &mock.Storyboards{Views: map[string]*model.StoryboardView{"v1": sampleView()}}
	svc, _ := storyboardVideoService(storyboards)
	svc.videoRepo.(*mock.VideoRepository).DeleteFunc = func(context.Context, string) error { return errors.New("db down") }

	if err := svc.Delete(context.Background(), "v1"); err == nil {
		t.Fatal("Delete succeeded")
	}
	if len(storyboards.Removed()) != 0 {
		t.Errorf("removed sprites of %v although the Video was not deleted", storyboards.Removed())
	}
}
