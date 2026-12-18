package mock

import (
	"context"
	"fmt"
	"time"
)

type MinIOClient struct {
	UploadThumbnailFunc                   func(ctx context.Context, objectKey, filePath string) error
	UploadPreviewFunc                     func(ctx context.Context, objectKey, filePath string) error
	UploadCoverFunc                       func(ctx context.Context, objectKey, filePath string) error
	UploadActressAvatarFunc               func(ctx context.Context, objectKey, filePath string) error
	GenerateThumbnailPresignedURLFunc     func(ctx context.Context, objectKey string, expiry time.Duration) (string, error)
	GeneratePreviewPresignedURLFunc       func(ctx context.Context, objectKey string, expiry time.Duration) (string, error)
	GenerateCoverPresignedURLFunc         func(ctx context.Context, objectKey string, expiry time.Duration) (string, error)
	GenerateActressAvatarPresignedURLFunc func(ctx context.Context, objectKey string, expiry time.Duration) (string, error)
	DeleteThumbnailFunc                   func(ctx context.Context, objectKey string) error
	DeletePreviewFunc                     func(ctx context.Context, objectKey string) error
}

func (m *MinIOClient) UploadThumbnail(ctx context.Context, objectKey, filePath string) error {
	if m.UploadThumbnailFunc == nil {
		return fmt.Errorf("mock: UploadThumbnailFunc not set")
	}
	return m.UploadThumbnailFunc(ctx, objectKey, filePath)
}

func (m *MinIOClient) GenerateThumbnailPresignedURL(ctx context.Context, objectKey string, expiry time.Duration) (string, error) {
	if m.GenerateThumbnailPresignedURLFunc == nil {
		return "", fmt.Errorf("mock: GenerateThumbnailPresignedURLFunc not set")
	}
	return m.GenerateThumbnailPresignedURLFunc(ctx, objectKey, expiry)
}

func (m *MinIOClient) DeleteThumbnail(ctx context.Context, objectKey string) error {
	if m.DeleteThumbnailFunc == nil {
		return fmt.Errorf("mock: DeleteThumbnailFunc not set")
	}
	return m.DeleteThumbnailFunc(ctx, objectKey)
}

func (m *MinIOClient) UploadPreview(ctx context.Context, objectKey, filePath string) error {
	if m.UploadPreviewFunc == nil {
		return fmt.Errorf("mock: UploadPreviewFunc not set")
	}
	return m.UploadPreviewFunc(ctx, objectKey, filePath)
}

func (m *MinIOClient) GeneratePreviewPresignedURL(ctx context.Context, objectKey string, expiry time.Duration) (string, error) {
	if m.GeneratePreviewPresignedURLFunc == nil {
		return "", fmt.Errorf("mock: GeneratePreviewPresignedURLFunc not set")
	}
	return m.GeneratePreviewPresignedURLFunc(ctx, objectKey, expiry)
}

func (m *MinIOClient) DeletePreview(ctx context.Context, objectKey string) error {
	if m.DeletePreviewFunc == nil {
		return fmt.Errorf("mock: DeletePreviewFunc not set")
	}
	return m.DeletePreviewFunc(ctx, objectKey)
}

func (m *MinIOClient) UploadCover(ctx context.Context, objectKey, filePath string) error {
	if m.UploadCoverFunc == nil {
		return fmt.Errorf("mock: UploadCoverFunc not set")
	}
	return m.UploadCoverFunc(ctx, objectKey, filePath)
}

func (m *MinIOClient) UploadActressAvatar(ctx context.Context, objectKey, filePath string) error {
	if m.UploadActressAvatarFunc == nil {
		return fmt.Errorf("mock: UploadActressAvatarFunc not set")
	}
	return m.UploadActressAvatarFunc(ctx, objectKey, filePath)
}

func (m *MinIOClient) GenerateCoverPresignedURL(ctx context.Context, objectKey string, expiry time.Duration) (string, error) {
	if m.GenerateCoverPresignedURLFunc == nil {
		return "", fmt.Errorf("mock: GenerateCoverPresignedURLFunc not set")
	}
	return m.GenerateCoverPresignedURLFunc(ctx, objectKey, expiry)
}

func (m *MinIOClient) GenerateActressAvatarPresignedURL(ctx context.Context, objectKey string, expiry time.Duration) (string, error) {
	if m.GenerateActressAvatarPresignedURLFunc == nil {
		return "", fmt.Errorf("mock: GenerateActressAvatarPresignedURLFunc not set")
	}
	return m.GenerateActressAvatarPresignedURLFunc(ctx, objectKey, expiry)
}
