# Recall spike (Stage 16): Postgres 18 on Alpine with pgvector compiled in. Staying on Alpine (musl) keeps the
# C library the existing data volumes were written with, so text collation is unchanged and no REINDEX is needed.
# Pattern from github.com/MiGoller/postgres-pgvector (Andy's reference). Throwaway; the product image comes later.
FROM postgres:18-alpine

ARG PGVECTOR_VERSION=v0.8.7

RUN apk add --no-cache --virtual .build-deps git make gcc musl-dev \
    && git clone --depth 1 --branch "${PGVECTOR_VERSION}" https://github.com/pgvector/pgvector.git /tmp/pgvector \
    && cd /tmp/pgvector \
    && make with_llvm=no \
    && make install with_llvm=no \
    && rm -rf /tmp/pgvector \
    && apk del .build-deps
