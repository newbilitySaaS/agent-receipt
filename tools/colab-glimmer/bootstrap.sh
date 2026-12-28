#!/usr/bin/env bash
set -euo pipefail

python3 "$(dirname "$0")/check_gpu.py"
if [[ ! ${1:-} =~ ^[0-9]+([.][0-9]+)?$ ]] || ! awk -v units="$1" 'BEGIN {exit !(units >= 10)}'; then
    echo "STOP - verify balance. Below 10 CU, disconnect now." >&2
    exit 1
fi
shift
if (( $# == 0 )); then
    echo "Usage: bash bootstrap.sh BALANCE PUBLIC_GGUF_URL [NEXT_SHARD_URL ...]" >&2
    exit 2
fi

mkdir -p /content/glimmer
cd /content/glimmer
exec 9>bootstrap.lock
flock -n 9 || { echo "Another bootstrap is running"; exit 1; }

# Only reuse processes launched from this directory with the expected binary.
running() {
    local pid
    [[ -s $1.pid ]] || return 1
    pid=$(cat "$1.pid")
    [[ $(readlink "/proc/$pid/cwd") == "$PWD" &&
       $(readlink "/proc/$pid/exe") == "$(realpath "$2")" ]]
}

start() {
    local service=$1
    shift
    if running "$service" "$1"; then
        echo "Reusing $service"
        return
    fi
    local port
    case "$service" in
        server) port=8082 ;;
        relay) port=8081 ;;
        tunnel) port="" ;;
    esac
    if [[ -n $port ]] && (true >"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
        echo "Port $port already in use by another process." >&2
        exit 1
    fi
    nohup "$@" 9>&- </dev/null >"$service.log" 2>&1 &
    echo "$!" >"$service.pid"
}

wait_for() {
    local service=$1 binary=$2 limit=$3
    shift 3
    for ((i=0; i<limit; i++)); do
        if running "$service" "$binary" && "$@"; then
            echo "$service ready"
            return
        fi
        kill -0 "$(cat "$service.pid")" 2>/dev/null || break
        sleep 1
    done
    echo "$service failed or timed out. See $PWD/$service.log" >&2
    exit 1
}

health() {
    curl -fs --max-time 2 "http://127.0.0.1:$1/health" >/dev/null
}

# Keep different revisions and shard sets in separate caches.
for url in "$@"; do
    if [[ ! $url =~ ^https://[a-zA-Z0-9.-]+/.+\.gguf$ || $url == *'?'* || $url == *'#'* ]]; then
        echo "Use direct public HTTPS URLs ending in .gguf" >&2
        exit 2
    fi
done
model_dir="models/$(printf '%s\n' "$@" | sha256sum | cut -d' ' -f1)"
model="$model_dir/${1##*/}"
server="$PWD/llama.cpp/build/bin/llama-server"
layers=${GPU_LAYERS:-auto}
if running server "$server"; then
    if [[ $(cat server.config) != "$model $layers" ]]; then
        echo "Stop the current server before changing model or layers." >&2
        exit 1
    fi
else
    mkdir -p "$model_dir"
    for url in "$@"; do
        file="$model_dir/${url##*/}"
        if [[ ! -s $file ]]; then
            curl -fLsS --retry 3 -o "$file.part" "$url"
            [[ $(head -c 4 "$file.part") == GGUF ]] || { echo "Invalid GGUF download"; exit 1; }
            mv "$file.part" "$file"
        fi
    done

    if [[ ! -x $server ]]; then
        if [[ ! -d llama.cpp ]]; then
            git clone --depth 1 --branch b8500 https://github.com/ggml-org/llama.cpp.git
        fi
        cmake -S llama.cpp -B llama.cpp/build -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=89 \
            -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_TESTS=OFF
        cmake --build llama.cpp/build --target llama-server -j 4
    fi
    echo "$model $layers" >server.config
    start server "$server" --model "$model" --host 127.0.0.1 --port 8082 \
        --ctx-size 262144 --parallel 1 --gpu-layers "$layers" \
        --flash-attn on --cache-type-k q4_0 --cache-type-v q4_0
fi
wait_for server "$server" 600 health 8082

if ! command -v socat >/dev/null; then
    apt-get update -qq
    apt-get install -y socat
fi
relay=$(command -v socat)
start relay "$relay" TCP-LISTEN:8081,bind=127.0.0.1,reuseaddr,fork TCP:127.0.0.1:8082
wait_for relay "$relay" 15 health 8081

if [[ ! -x cloudflared ]]; then
    curl -fLsS --retry 3 -o cloudflared.part \
        https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
    chmod +x cloudflared.part
    mv cloudflared.part cloudflared
fi
start tunnel "$PWD/cloudflared" tunnel --no-autoupdate --url http://127.0.0.1:8081
wait_for tunnel "$PWD/cloudflared" 60 grep -q 'Registered tunnel connection' tunnel.log
grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log | tail -1
