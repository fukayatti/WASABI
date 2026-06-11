#!/usr/bin/env bash
set -e

# Colors for nice output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}=== WASABI Build Orchestrator ===${NC}"

# 1. Compile Guest WASM
echo -e "${BLUE}[1/4] Compiling Guest WebAssembly module...${NC}"
cargo build --target wasm32-wasip1 --release -p wasm-guest

# 2. Copy compiled WASM to host workspace
echo -e "${BLUE}[2/4] Copying compiled Guest WASM to Host directory...${NC}"
mkdir -p host
cp target/wasm32-wasip1/release/wasm_guest.wasm host/app.wasm
cp target/wasm32-wasip1/release/wasm_guest.wasm app.wasm # also copy to root just in case

# 3. Build Host App
echo -e "${BLUE}[3/4] Building WASABI Host Application...${NC}"
cargo build --release -p wasabi-host

# 4. Launch Application
echo -e "${GREEN}[4/4] Launching WASABI Framework!${NC}"
echo -e "${BLUE}Running cargo run --release -p wasabi-host...${NC}"
cargo run --release -p wasabi-host
