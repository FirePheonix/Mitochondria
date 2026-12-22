# Linux worker for the Docker test network. Build from the repo root:
#   docker build -f scripts/docker-net/Dockerfile -t mito-net-worker .
FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release -p mito-worker -p mito \
 && cp target/release/mito-worker target/release/mito /usr/local/bin/

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates procps \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m dev
COPY --from=build /usr/local/bin/mito-worker /usr/local/bin/mito /usr/local/bin/
COPY scripts/docker-net/fake-claude /usr/local/bin/claude
RUN sed -i 's/\r$//' /usr/local/bin/claude && chmod +x /usr/local/bin/claude
USER dev
# Claude's sign-in lives here; up.ps1 keeps it on a volume per container.
RUN mkdir -p /home/dev/.claude
WORKDIR /home/dev
ENTRYPOINT []
