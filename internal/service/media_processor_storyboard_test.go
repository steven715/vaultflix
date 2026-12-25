package service

import (
	"context"
	"errors"
	"image"
	"image/color"
	_ "image/jpeg"
	"os"
	"reflect"
	"testing"

	"github.com/steven/vaultflix/internal/mock"
	"github.com/steven/vaultflix/internal/model"
)

// spriteStore is a MinIO fake that keeps a decoded copy of every sprite
// uploaded, so tests can look at what was stored after the temp files are gone.
type spriteStore struct {
	mock.MinIOClient
	keys    []string
	sprites map[string]image.Image
	paths   []string
	deleted []string
	failAt  int // 1-based upload to fail; 0 = never
}

func newSpriteStore(t *testing.T) *spriteStore {
	t.Helper()
	s := &spriteStore{sprites: map[string]image.Image{}}
	s.UploadStoryboardSpriteFunc = func(_ context.Context, key, path string) error {
		if s.failAt == len(s.keys)+1 {
			return errors.New("minio down")
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		img, _, err := image.Decode(f)
		if err != nil {
			return err
		}
		s.keys = append(s.keys, key)
		s.paths = append(s.paths, path)
		s.sprites[key] = img
		return nil
	}
	s.DeleteStoryboardSpriteFunc = func(_ context.Context, key string) error {
		s.deleted = append(s.deleted, key)
		return nil
	}
	return s
}

func greyAt(img image.Image, x, y int) int {
	return int(color.GrayModel.Convert(img.At(x, y)).(color.Gray).Y)
}

func makeStoryboard(t *testing.T, frames int) (*model.Storyboard, *spriteStore, *mock.MediaTool) {
	t.Helper()
	tool := &mock.MediaTool{Dir: t.TempDir(), StoryboardFrames: frames}
	store := newSpriteStore(t)
	sb, err := NewMediaProcessor(tool, store).MakeStoryboard(context.Background(),
		model.MediaFile{VideoID: "v1", Path: "/mnt/host/D/a.mkv", DurationSeconds: frames * 10})
	if err != nil {
		t.Fatalf("MakeStoryboard: %v", err)
	}
	return sb, store, tool
}

func TestMediaProcessor_MakeStoryboard_DescribesWhatItStored(t *testing.T) {
	sb, store, _ := makeStoryboard(t, 205)

	want := &model.Storyboard{VideoID: "v1", IntervalSeconds: 10, FrameWidth: 160, FrameHeight: 90, Columns: 10, Rows: 10, FrameCount: 205}
	if !reflect.DeepEqual(sb, want) {
		t.Errorf("got %+v, want %+v", sb, want)
	}
	wantKeys := []string{"storyboards/v1/0.jpg", "storyboards/v1/1.jpg", "storyboards/v1/2.jpg"}
	if !reflect.DeepEqual(store.keys, wantKeys) {
		t.Errorf("uploaded %v, want %v", store.keys, wantKeys)
	}
}

// Frame n sits at column n%10, row n/10 of sprite n/100: the player crops by
// exactly this arithmetic.
func TestMediaProcessor_MakeStoryboard_PacksFramesInTimeOrder(t *testing.T) {
	_, store, _ := makeStoryboard(t, 205)

	for _, n := range []int{0, 1, 9, 10, 57, 99, 100, 199, 200, 204} {
		sprite := store.sprites[storyboardSpriteKey("v1", n/100)]
		col, row := (n%100)%10, (n%100)/10
		got := greyAt(sprite, col*160+80, row*90+45)
		if want := int(mock.FrameShade(n)); got < want-6 || got > want+6 {
			t.Errorf("frame %d (sprite %d, column %d, row %d) has shade %d, want %d", n, n/100, col, row, got, want)
		}
	}
}

func TestMediaProcessor_MakeStoryboard_SpriteIsOnlyAsBigAsItsFrames(t *testing.T) {
	tests := []struct {
		name          string
		frames        int
		sprite        int
		width, height int
	}{
		{"full sprite", 205, 0, 1600, 900},
		{"last sprite with one short row", 205, 2, 800, 90},
		{"rows are full width once there is more than one", 112, 1, 1600, 180},
		{"single frame", 1, 0, 160, 90},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, store, _ := makeStoryboard(t, tt.frames)
			b := store.sprites[storyboardSpriteKey("v1", tt.sprite)].Bounds()
			if b.Dx() != tt.width || b.Dy() != tt.height {
				t.Errorf("sprite %d is %dx%d, want %dx%d", tt.sprite, b.Dx(), b.Dy(), tt.width, tt.height)
			}
		})
	}
}

func TestMediaProcessor_MakeStoryboard_LeavesNoTempFiles(t *testing.T) {
	_, store, tool := makeStoryboard(t, 120)

	for _, path := range append(tool.Created(), store.paths...) {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Errorf("%s still exists", path)
		}
	}
}

func TestMediaProcessor_MakeStoryboard_Errors(t *testing.T) {
	tests := []struct {
		name string
		tool *mock.MediaTool
	}{
		{"ffmpeg fails", &mock.MediaTool{StoryboardErr: errors.New("exit 1")}},
		{"no frame could be read", &mock.MediaTool{StoryboardFrames: 0}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tt.tool.Dir = t.TempDir()
			store := newSpriteStore(t)
			sb, err := NewMediaProcessor(tt.tool, store).MakeStoryboard(context.Background(), model.MediaFile{VideoID: "v1", Path: "/x/a.mkv"})
			if err == nil {
				t.Fatalf("MakeStoryboard succeeded with %+v", sb)
			}
			if len(store.keys) != 0 {
				t.Errorf("uploaded %v", store.keys)
			}
			for _, path := range tt.tool.Created() {
				if _, err := os.Stat(path); !os.IsNotExist(err) {
					t.Errorf("%s still exists", path)
				}
			}
		})
	}
}

// A Storyboard is all or nothing: half of one would show previews for only
// part of the Video.
func TestMediaProcessor_MakeStoryboard_UploadFailureRemovesWhatWasUploaded(t *testing.T) {
	tool := &mock.MediaTool{Dir: t.TempDir(), StoryboardFrames: 250}
	store := newSpriteStore(t)
	store.failAt = 3

	_, err := NewMediaProcessor(tool, store).MakeStoryboard(context.Background(), model.MediaFile{VideoID: "v1", Path: "/x/a.mkv"})
	if err == nil {
		t.Fatal("MakeStoryboard succeeded")
	}
	want := []string{"storyboards/v1/0.jpg", "storyboards/v1/1.jpg"}
	if !reflect.DeepEqual(store.deleted, want) {
		t.Errorf("deleted %v, want %v", store.deleted, want)
	}
}
