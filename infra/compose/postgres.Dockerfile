# Postgres 18 on Alpine with pgvector compiled in, for Recall (0.8.0). Staying on Alpine (musl) keeps the C library
# existing data volumes were written with, so text collation is unchanged and no REINDEX is needed: moving an install
# from postgres:18-alpine is an image swap (proven on a copy of real data in the Recall spike, 2026-12-04).
# Pattern from github.com/MiGoller/postgres-pgvector. Built by .github/workflows/images.yml as vtt-chat-postgres.
FROM postgres:18-alpine

ARG PGVECTOR_VERSION=v0.8.7

RUN apk add --no-cache --virtual .build-deps git make gcc musl-dev \
    && git clone --depth 1 --branch "${PGVECTOR_VERSION}" https://github.com/pgvector/pgvector.git /tmp/pgvector \
    && cd /tmp/pgvector \
    # OPTFLAGS="": pgvector builds with -march=native by default, which uses the build machine's newest instructions; an
    # image built in CI then dies with "Illegal instruction" on an older CPU (a no-AVX server did, on 0.8.0-dev.1).
    && make with_llvm=no OPTFLAGS="" \
    && make install with_llvm=no OPTFLAGS="" \
    && rm -rf /tmp/pgvector \
    && apk del .build-deps
