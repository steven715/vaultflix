#!/bin/bash
# =============================================================================
# Integration test: transcode Play Mode → HLS 播放鏈（manifest → segment → 可解碼）
# 對 sample_mpeg4.avi 與 sample_wmv2.wmv 各跑一遍:
#   1. 已匯入且 play_mode == "transcode"
#   2. 取得 stream token，輪詢 manifest 直到 200（容忍首播 lazy 探測）+ VOD/ENDLIST
#   3. 首段 200，產物為 h264 + aac，且 ffmpeg 能完整解碼（無 error）
#   4. 跳抓末段（非零 start 的 on-demand 轉碼）200，同樣 h264 + aac、可解碼
#   5. 再抓一次末段：200、內容相同，且明顯比第一次快（命中 transcode 快取）
# 前置條件: test-runner 需有 ffmpeg/ffprobe（docker-compose.yml 的 test-runner 會 apk 安裝）
# fixture 由 scripts/gen_fixtures.sh 產生
# =============================================================================

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR}/test_helpers.sh"

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

bold "=== HLS transcode 播放鏈整合測試 ==="
check_prerequisites
for tool in ffmpeg ffprobe; do
    if ! command -v "$tool" &>/dev/null; then
        red "${tool} 未安裝"; exit 1
    fi
done

ADMIN_TOKEN=$(login_as "$ADMIN_USER" "$ADMIN_PASS")

# 自我佈建（冪等）：test_videos.sh 會刪掉最新匯入的影片，重新匯入補回來
echo ""
bold "[pre] 確保 transcode fixture 已匯入"
import_fixture_source "$ADMIN_TOKEN"
green "  匯入完成（或全部跳過）"

# probe_codec <file> <stream selector> — mpegts 會對同一 stream 印多行，取第一行
probe_codec() {
    ffprobe -v error -select_streams "$2" -show_entries stream=codec_name \
        -of csv=p=0 "$1" 2>/dev/null | head -1 | cut -d, -f1
}

# fetch_segment <url> <out file> — 印出 "<http_code> <time_total>"
fetch_segment() {
    curl -s -o "$2" -w "%{http_code} %{time_total}\n" "$1"
}

# assert_playable_segment <label> <file> — h264 + aac 且完整解碼無 error
assert_playable_segment() {
    local label="$1" file="$2" decode_errors
    assert_eq "${label} 視訊為 h264" "h264" "$(probe_codec "$file" v:0)"
    assert_eq "${label} 音訊為 aac" "aac" "$(probe_codec "$file" a:0)"
    decode_errors=$(ffmpeg -hide_banner -v error -i "$file" -f null - 2>&1 || echo "ffmpeg exited non-zero")
    assert_eq "${label} 可完整解碼（無 error）" "" "$decode_errors"
}

check_transcode_video() {
    local filename="$1" video_id play_mode stream_token code playlist
    local first_seg last_seg first_time last_time second_time faster
    local base="${API_BASE}/api/videos"

    echo ""
    bold "[${filename}] play_mode 與 manifest"

    video_id=$(curl -s "${base}?page_size=100" -H "Authorization: Bearer ${ADMIN_TOKEN}" \
        | jq -r --arg f "$filename" '.data[] | select(.original_filename == $f) | .id' | head -1)
    assert_not_empty "找到 ${filename} 的影片 ID" "$video_id"

    play_mode=$(curl -s "${base}/${video_id}" -H "Authorization: Bearer ${ADMIN_TOKEN}" \
        | jq -r '.data.play_mode // empty')
    assert_eq "${filename} play_mode 為 transcode" "transcode" "$play_mode"

    stream_token=$(curl -s "${base}/${video_id}/stream-token" -H "Authorization: Bearer ${ADMIN_TOKEN}" \
        | jq -r '.data.token // empty')
    assert_not_empty "stream token 不為空" "$stream_token"

    playlist="${WORK_DIR}/${filename}.m3u8"
    code=""
    for _ in $(seq 1 60); do
        code=$(curl -s -o "$playlist" -w "%{http_code}" \
            "${base}/${video_id}/hls/index.m3u8?token=${stream_token}")
        [ "$code" = "200" ] && break
        sleep 0.5
    done
    assert_eq "manifest 回 200（容忍首播 lazy 探測）" "200" "$code"
    assert_contains "manifest 為 VOD 類型" "$(cat "$playlist")" "#EXT-X-PLAYLIST-TYPE:VOD"
    assert_contains "manifest 包含 ENDLIST" "$(cat "$playlist")" "#EXT-X-ENDLIST"
    # 30s 影片 / 6s 分段：至少要有多段，跳抓末段才會走非零 start
    assert_gte "manifest 至少 4 段" 4 "$(grep -cE '^seg[0-9]{5}\.ts' "$playlist")"

    first_seg=$(grep -E '^seg[0-9]{5}\.ts\?token=' "$playlist" | head -1)
    last_seg=$(grep -E '^seg[0-9]{5}\.ts\?token=' "$playlist" | tail -1)

    bold "[${filename}] 首段"
    read -r code first_time < <(fetch_segment "${base}/${video_id}/hls/${first_seg}" "${WORK_DIR}/first.ts")
    assert_eq "首段回 200" "200" "$code"
    assert_playable_segment "首段" "${WORK_DIR}/first.ts"

    bold "[${filename}] 跳抓末段（on-demand 轉碼）"
    read -r code last_time < <(fetch_segment "${base}/${video_id}/hls/${last_seg}" "${WORK_DIR}/last.ts")
    assert_eq "末段回 200" "200" "$code"
    assert_playable_segment "末段" "${WORK_DIR}/last.ts"

    bold "[${filename}] 末段第二次請求命中快取"
    read -r code second_time < <(fetch_segment "${base}/${video_id}/hls/${last_seg}" "${WORK_DIR}/again.ts")
    assert_eq "第二次請求回 200" "200" "$code"
    assert_eq "第二次內容與第一次相同" "$(md5sum < "${WORK_DIR}/last.ts")" "$(md5sum < "${WORK_DIR}/again.ts")"
    # 轉碼要起 ffmpeg + ffprobe 驗證，快取命中只讀檔；不到一半時間才算命中
    faster=$(awk -v a="$second_time" -v b="$last_time" 'BEGIN { print (a * 2 < b) ? "yes" : "no" }')
    assert_eq "第二次（${second_time}s）不到第一次（${last_time}s）的一半" "yes" "$faster"
    echo "  首段 ${first_time}s"
}

check_transcode_video "sample_mpeg4.avi"
check_transcode_video "sample_wmv2.wmv"

# ---------------------------------------------------------------------------
print_summary "HLS transcode 播放鏈"
exit $?
