package service

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/steven/vaultflix/internal/mock"
	"github.com/steven/vaultflix/internal/model"
)

func storyboardVideo() *model.Video {
	src, fp := "s1", "movie.mkv"
	return &model.Video{ID: "v1", DurationSeconds: 100, SourceID: &src, FilePath: &fp}
}

func TestStoryboardBackfill_List_ReturnsVideosWithoutAStoryboard(t *testing.T) {
	missing := []model.Video{{ID: "a"}, {ID: "b"}}
	backfill := NewStoryboardBackfill(&mock.Storyboards{Missing: missing}, mock.ResolveUnder("/mnt/host/D"))

	got, err := backfill.List(context.Background())
	if err != nil || !reflect.DeepEqual(got, missing) {
		t.Errorf("List = %v, %v, want %v", got, err, missing)
	}
}

func TestStoryboardBackfill_ProcessOne_BuildsFromTheVideosFile(t *testing.T) {
	storyboards := &mock.Storyboards{}

	err := NewStoryboardBackfill(storyboards, mock.ResolveUnder("/mnt/host/D")).ProcessOne(context.Background(), storyboardVideo())
	if err != nil {
		t.Fatalf("ProcessOne: %v", err)
	}
	if want := []string{"v1 /mnt/host/D/movie.mkv"}; !reflect.DeepEqual(storyboards.Built(), want) {
		t.Errorf("built %v, want %v", storyboards.Built(), want)
	}
}

func TestStoryboardBackfill_ProcessOne_Failures(t *testing.T) {
	tests := []struct {
		name      string
		files     mediaFileResolver
		buildErr  error
		want      error // nil = any error
		wantBuilt int
	}{
		{"disabled Media Source is skipped", mock.ResolveFailing(model.ErrMediaSourceDisabled), nil, model.ErrMediaSourceDisabled, 0},
		{"file is gone", mock.ResolveFailing(model.ErrPathNotExist), nil, model.ErrPathNotExist, 0},
		{"frames cannot be read", mock.ResolveUnder("/mnt/host/D"), errors.New("ffmpeg exit 1"), nil, 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			storyboards := &mock.Storyboards{BuildErr: tt.buildErr}
			err := NewStoryboardBackfill(storyboards, tt.files).ProcessOne(context.Background(), storyboardVideo())
			if err == nil || (tt.want != nil && !errors.Is(err, tt.want)) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
			if len(storyboards.Built()) != tt.wantBuilt {
				t.Errorf("built %v, want %d builds", storyboards.Built(), tt.wantBuilt)
			}
		})
	}
}
