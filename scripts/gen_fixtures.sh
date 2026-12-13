#!/bin/bash
# =============================================================================
# 重生整合測試 fixtures(.ci/fixtures/)
#
# 使用方式: bash scripts/gen_fixtures.sh   (需要 ffmpeg 在 PATH)
#
# sample_h264.mkv 的關鍵屬性 —— 重生時不可丟失:
#   - `-bf 2`:B-frames(video_delay > 0)是 remux seek 錯位 bug 的觸發條件
#     (ffmpeg CLI 對這類輸入的 input seek 會把 -ss 目標自動減 3/23s)。
#     沒有 B-frames 的 fixture 會讓 HLS 整合測試無聲失去對該 bug 的覆蓋。
#   - 30 秒、GOP 2s(-g 48 @24fps):產生多個 6s 分段,讓「跳抓最末段」
#     測試真正走到非零 start 的 on-demand 切段路徑。
#   - h264 + aac + mkv:落在 play_mode == "remux" 的分類。
#
# 配方與 internal/streaming/segment_generator_ffmpeg_test.go 的 makeMKVFixture
# 一致(該測試自產 fixture,不吃這裡的檔案;兩邊同步改)。
#
# sample_mpeg4.avi / sample_wmv2.wmv:落在 play_mode == "transcode"(編碼不相容),
# 供 test_hls_transcode.sh 端到端驗證 manifest → segment → 可解碼。
#   - mpeg4 帶 `-bf 2`(B-frames 是 seek 錯位的觸發條件,同上);wmv2 是另一種常見舊編碼
#   - 30 秒、GOP 2s:多個 6s 分段,跳抓末段才會走非零 start 的轉碼路徑
#   - -q:v 31 / 單聲道 32k:壓到最小以控制 repo 內檔案大小
# 來源畫面、長度、GOP 與 internal/streaming/transcode_generator_ffmpeg_test.go 的
# makeTranscodeFixture 相同;壓縮參數是刻意的差異(Go 測試自產 fixture、不進 repo,
# 不需要壓縮)。
# =============================================================================

set -euo pipefail
cd "$(dirname "$0")/.."

ffmpeg -hide_banner -loglevel error \
    -f lavfi -i "testsrc2=size=160x120:rate=24" \
    -f lavfi -i "sine=frequency=440:sample_rate=44100" \
    -t 30 \
    -c:v libx264 -preset veryfast -crf 35 -bf 2 \
    -g 48 -keyint_min 48 -sc_threshold 0 \
    -c:a aac -b:a 32k -ac 1 \
    -y .ci/fixtures/sample_h264.mkv

gen_transcode_fixture() {
    local out="$1"; shift
    ffmpeg -hide_banner -loglevel error \
        -f lavfi -i "testsrc2=size=320x240:rate=24" \
        -f lavfi -i "sine=frequency=440:sample_rate=44100" \
        -t 30 -g 48 "$@" -ac 1 -b:a 32k \
        -y "$out"
}
gen_transcode_fixture .ci/fixtures/sample_mpeg4.avi -c:v mpeg4 -bf 2 -q:v 31 -c:a libmp3lame
gen_transcode_fixture .ci/fixtures/sample_wmv2.wmv -c:v wmv2 -q:v 31 -c:a wmav2

for f in sample_h264.mkv sample_mpeg4.avi sample_wmv2.wmv; do
    echo "regenerated .ci/fixtures/$f:"
    ffprobe -v error -select_streams v:0 \
        -show_entries "stream=codec_name,has_b_frames:format=duration" \
        -of default ".ci/fixtures/$f"
done
