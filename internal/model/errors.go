package model

import "errors"

var (
	ErrNotFound           = errors.New("resource not found")
	ErrAlreadyExists      = errors.New("resource already exists")
	ErrConflict           = errors.New("resource conflict")
	ErrAccountDisabled    = errors.New("account is disabled")
	ErrCannotDisableAdmin = errors.New("cannot disable admin account")
	ErrPathNotAllowed     = errors.New("path is not within allowed mount prefix")
	ErrPathNotExist       = errors.New("path does not exist on filesystem")
	ErrInvalidInput       = errors.New("invalid input")
)

// ErrStreamPreparing 表示 Video 的 Keyframe Index 尚未就緒、探測已在背景進行，
// 稍後重試即可播放。
var ErrStreamPreparing = errors.New("stream is preparing")

// ErrKeyframeIndexFailed 表示 Video 的 Keyframe Index 最近一次探測失敗，在冷卻期內
// 不再重探；remux 串流在那之前無法播放。
var ErrKeyframeIndexFailed = errors.New("keyframe index probe failed")

// ErrNotHLS 表示 Video 的 Play Mode 是 direct，直接串流原檔，不經 HLS 播放。
var ErrNotHLS = errors.New("video plays directly, not over hls")

// ErrMediaSourceDisabled 表示 Video 所屬的 Media Source 已停用，不可讀取其檔案。
var ErrMediaSourceDisabled = errors.New("media source is disabled")

// ErrCodeNotFound 表示來源站找不到該番號的頁面。
var ErrCodeNotFound = errors.New("code not found at source")

// ErrScrapeBlocked 表示被 Cloudflare / JS challenge 擋下。
var ErrScrapeBlocked = errors.New("scrape blocked by challenge")

// ErrSourceUnavailable 表示來源站連線失敗 / 非預期狀態。
var ErrSourceUnavailable = errors.New("scrape source unavailable")

// ErrJobItemSkipped 表示 Job 中的一項被略過（例如重複的檔案、Media Source 已停用），
// 不算成功也不算失敗。
var ErrJobItemSkipped = errors.New("job item skipped")

// NotFoundError names which resource is missing when an operation touches
// several (e.g. tagging a Video: the Video or the Tag). It matches ErrNotFound.
type NotFoundError struct {
	What string // e.g. "video", "tag"
}

func (e *NotFoundError) Error() string { return e.What + " not found" }

func (e *NotFoundError) Unwrap() error { return ErrNotFound }

// InvalidParamError says which request parameter is invalid and how, in words
// for the API caller. It matches ErrInvalidInput.
type InvalidParamError struct {
	Message string // e.g. "page must be a positive integer"
}

func (e *InvalidParamError) Error() string { return e.Message }

func (e *InvalidParamError) Unwrap() error { return ErrInvalidInput }
