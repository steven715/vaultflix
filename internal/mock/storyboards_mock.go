package mock

import (
	"context"
	"sync"

	"github.com/steven/vaultflix/internal/model"
)

// StoryboardRepository is a hand-written in-memory fake of
// repository.StoryboardRepository. Missing is what ListVideosMissing returns.
type StoryboardRepository struct {
	UpsertErr error
	Missing   []model.Video

	mu     sync.Mutex
	stored map[string]model.Storyboard
}

func (m *StoryboardRepository) Get(ctx context.Context, videoID string) (*model.Storyboard, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	sb, ok := m.stored[videoID]
	if !ok {
		return nil, model.ErrNotFound
	}
	return &sb, nil
}

func (m *StoryboardRepository) Upsert(ctx context.Context, sb *model.Storyboard) error {
	if m.UpsertErr != nil {
		return m.UpsertErr
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stored == nil {
		m.stored = map[string]model.Storyboard{}
	}
	m.stored[sb.VideoID] = *sb
	return nil
}

func (m *StoryboardRepository) ListVideosMissing(ctx context.Context) ([]model.Video, error) {
	return m.Missing, nil
}

// Storyboards is a hand-written fake of the service-side Storyboard seams
// (building, listing, viewing, removing). It records what it was asked.
type Storyboards struct {
	BuildErr error
	Missing  []model.Video
	// Views is the Storyboard each Video has; a Video not in it has none.
	Views   map[string]*model.StoryboardView
	ViewErr error

	mu      sync.Mutex
	built   []string
	removed []string
}

func (m *Storyboards) Build(ctx context.Context, v *model.Video, absPath string) error {
	m.mu.Lock()
	m.built = append(m.built, v.ID+" "+absPath)
	m.mu.Unlock()
	return m.BuildErr
}

func (m *Storyboards) ListVideosMissing(ctx context.Context) ([]model.Video, error) {
	return m.Missing, nil
}

func (m *Storyboards) View(ctx context.Context, videoID string) (*model.StoryboardView, error) {
	if m.ViewErr != nil {
		return nil, m.ViewErr
	}
	view, ok := m.Views[videoID]
	if !ok {
		return nil, model.ErrNotFound
	}
	return view, nil
}

func (m *Storyboards) Lookup(ctx context.Context, videoID string) (*model.Storyboard, error) {
	view, ok := m.Views[videoID]
	if !ok {
		return nil, model.ErrNotFound
	}
	return &view.Storyboard, nil
}

func (m *Storyboards) RemoveSprites(ctx context.Context, sb *model.Storyboard) {
	m.mu.Lock()
	m.removed = append(m.removed, sb.VideoID)
	m.mu.Unlock()
}

// Built returns "<video id> <path>" for every Build call.
func (m *Storyboards) Built() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]string(nil), m.built...)
}

// Removed returns the Video id of every RemoveSprites call.
func (m *Storyboards) Removed() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]string(nil), m.removed...)
}
