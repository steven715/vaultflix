package service

import (
	"context"
	"fmt"
	"image"
	"image/draw"
	"image/jpeg"
	"log/slog"
	"os"
	"path/filepath"
	"sort"

	"github.com/steven/vaultflix/internal/model"
)

// storyboardLayout is how every Storyboard is cut. A frame every 10 seconds,
// 90 pixels tall, 100 to a sprite: about 250 kB per sprite, 2 MB for a
// two-hour Video. The layout is recorded with each Storyboard, so changing it
// here only affects the ones made afterwards.
func storyboardLayout() model.StoryboardLayout {
	return model.StoryboardLayout{IntervalSeconds: 10, FrameHeight: 90, Columns: 10, Rows: 10}
}

const storyboardSpriteQuality = 75

// MakeStoryboard takes a frame of f every few seconds, packs them into sprite
// images, uploads those and returns the Storyboard describing them (not yet
// recorded anywhere). Returns a wrapped ffmpeg/upload error, in which case no
// sprite is left in storage.
func (p *MediaProcessor) MakeStoryboard(ctx context.Context, f model.MediaFile) (*model.Storyboard, error) {
	layout := storyboardLayout()
	dir, err := p.tool.ExtractStoryboardFrames(ctx, f.Path, layout)
	if err != nil {
		return nil, fmt.Errorf("failed to extract storyboard frames of video %s: %w", f.VideoID, err)
	}
	defer removeTempDir(dir)

	frames, err := filepath.Glob(filepath.Join(dir, "*.jpg"))
	if err != nil {
		return nil, fmt.Errorf("failed to list storyboard frames of video %s: %w", f.VideoID, err)
	}
	if len(frames) == 0 {
		return nil, fmt.Errorf("no storyboard frame could be read from video %s", f.VideoID)
	}
	sort.Strings(frames)

	sb := &model.Storyboard{
		VideoID: f.VideoID, IntervalSeconds: layout.IntervalSeconds,
		Columns: layout.Columns, Rows: layout.Rows, FrameCount: len(frames),
	}
	if err := p.uploadSprites(ctx, sb, frames); err != nil {
		return nil, err
	}
	return sb, nil
}

// uploadSprites packs frames into sb's sprites and uploads them in order,
// filling in sb's frame size. A failure removes the sprites already uploaded.
func (p *MediaProcessor) uploadSprites(ctx context.Context, sb *model.Storyboard, frames []string) error {
	perSprite := sb.Columns * sb.Rows
	for index := 0; index*perSprite < len(frames); index++ {
		end := min((index+1)*perSprite, len(frames))
		size, err := p.uploadSprite(ctx, storyboardSpriteKey(sb.VideoID, index), frames[index*perSprite:end], sb.Columns)
		if err != nil {
			p.removeSprites(ctx, sb.VideoID, index)
			return fmt.Errorf("failed to store storyboard sprite %d of video %s: %w", index, sb.VideoID, err)
		}
		sb.FrameWidth, sb.FrameHeight = size.X, size.Y
	}
	return nil
}

// uploadSprite packs frames into one sprite, columns to a row, uploads it as
// key and returns the size of a frame.
func (p *MediaProcessor) uploadSprite(ctx context.Context, key string, frames []string, columns int) (image.Point, error) {
	sprite, frameSize, err := composeSprite(frames, columns)
	if err != nil {
		return image.Point{}, err
	}
	tmp, err := writeJPEG(sprite)
	if err != nil {
		return image.Point{}, err
	}
	defer removeTemp(tmp, "")
	if err := p.minio.UploadStoryboardSprite(ctx, key, tmp); err != nil {
		return image.Point{}, fmt.Errorf("upload: %w", err)
	}
	return frameSize, nil
}

// removeSprites deletes the first count sprites of a Video's Storyboard, best
// effort.
func (p *MediaProcessor) removeSprites(ctx context.Context, videoID string, count int) {
	for index := 0; index < count; index++ {
		key := storyboardSpriteKey(videoID, index)
		if err := p.minio.DeleteStoryboardSprite(ctx, key); err != nil {
			slog.Warn("failed to delete storyboard sprite, orphan object may remain", "video_id", videoID, "key", key, "error", err)
		}
	}
}

// StoryboardSpriteURLs returns a URL the browser can load for each sprite of
// sb, in order, or a wrapped presign error.
func (p *MediaProcessor) StoryboardSpriteURLs(ctx context.Context, sb *model.Storyboard) ([]string, error) {
	urls := make([]string, 0, sb.SpriteCount())
	for index := 0; index < sb.SpriteCount(); index++ {
		u, err := p.minio.GenerateStoryboardSpriteURL(ctx, storyboardSpriteKey(sb.VideoID, index))
		if err != nil {
			return nil, fmt.Errorf("failed to sign storyboard sprite %d of video %s: %w", index, sb.VideoID, err)
		}
		urls = append(urls, u)
	}
	return urls, nil
}

// RemoveStoryboard deletes sb's sprites from storage, best effort: a sprite
// that cannot be deleted is logged and left behind.
func (p *MediaProcessor) RemoveStoryboard(ctx context.Context, sb *model.Storyboard) {
	p.removeSprites(ctx, sb.VideoID, sb.SpriteCount())
}

// composeSprite draws frames left to right, top to bottom, columns to a row,
// and returns the sprite with the size of one frame. The sprite is only as
// big as its frames: a single short row is not padded to full width.
func composeSprite(frames []string, columns int) (*image.RGBA, image.Point, error) {
	var sprite *image.RGBA
	var size image.Point
	for n, path := range frames {
		frame, err := readJPEG(path)
		if err != nil {
			return nil, image.Point{}, err
		}
		if sprite == nil {
			size = frame.Bounds().Size()
			rows := (len(frames) + columns - 1) / columns
			sprite = image.NewRGBA(image.Rect(0, 0, min(len(frames), columns)*size.X, rows*size.Y))
		}
		if frame.Bounds().Size() != size {
			return nil, image.Point{}, fmt.Errorf("storyboard frame %s is %v, expected %v", filepath.Base(path), frame.Bounds().Size(), size)
		}
		at := image.Pt((n%columns)*size.X, (n/columns)*size.Y)
		draw.Draw(sprite, image.Rectangle{Min: at, Max: at.Add(size)}, frame, frame.Bounds().Min, draw.Src)
	}
	return sprite, size, nil
}

func readJPEG(path string) (image.Image, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("failed to open storyboard frame: %w", err)
	}
	defer f.Close()
	img, err := jpeg.Decode(f)
	if err != nil {
		return nil, fmt.Errorf("failed to decode storyboard frame %s: %w", filepath.Base(path), err)
	}
	return img, nil
}

// writeJPEG writes img to a temp file the caller removes.
func writeJPEG(img image.Image) (string, error) {
	tmp, err := os.CreateTemp("", "vaultflix-sprite-*.jpg")
	if err != nil {
		return "", fmt.Errorf("failed to create temp file for storyboard sprite: %w", err)
	}
	if err := jpeg.Encode(tmp, img, &jpeg.Options{Quality: storyboardSpriteQuality}); err != nil {
		tmp.Close()
		removeTemp(tmp.Name(), "")
		return "", fmt.Errorf("failed to encode storyboard sprite: %w", err)
	}
	if err := tmp.Close(); err != nil {
		removeTemp(tmp.Name(), "")
		return "", fmt.Errorf("failed to write storyboard sprite: %w", err)
	}
	return tmp.Name(), nil
}
