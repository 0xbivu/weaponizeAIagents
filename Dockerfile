FROM rust:1-slim-bookworm@sha256:bb875b0f8ce726053e259034848c471840e96bfe591fd52556178ae9a05e6126 AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY static ./static
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/build/target \
    cargo build --release --locked && cp target/release/agent-guide /agent-guide

FROM build AS checks
RUN rustup component add rustfmt clippy
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/build/target \
    cargo fmt --check && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings

FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
LABEL org.opencontainers.image.title="weaponizeAIagents" \
    org.opencontainers.image.source="https://github.com/0xbivu/weaponizeAIagents" \
    org.opencontainers.image.licenses="MIT"
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home guide \
    && mkdir -p /app/data && chown guide:guide /app/data
WORKDIR /app
COPY --from=build /agent-guide /usr/local/bin/agent-guide
COPY LICENSE /usr/share/doc/weaponizeAIagents/LICENSE
USER guide
ENV AGENT_GUIDE_BIND=0.0.0.0:8765 AGENT_GUIDE_CONTAINER=1 AGENT_GUIDE_DATA=/app/data
EXPOSE 8765
ENTRYPOINT ["agent-guide"]
