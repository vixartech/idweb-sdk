TS_UNIT_TEST_COMMAND ?= pnpm test
SOURCES := src tools

.PHONY: ts/install ts/check ts/lib/check ts/typecheck ts/build ts/test/unit ts/audit
.PHONY: ts/biome/check ts/biome/write ts/format ts/format/check ts/lint ts/lint/check

ts/lib/check: ts/biome/check ts/typecheck

ts/install:
	pnpm install

ts/check:
	pnpm run check:ci

ts/typecheck:
	pnpm exec tsc --noEmit --incremental false

ts/biome/check:
	pnpm exec biome check --error-on-warnings $(SOURCES)

ts/biome/write:
	pnpm exec biome check --write $(SOURCES)

ts/format:
	pnpm exec biome format --write $(SOURCES)

ts/format/check:
	pnpm exec biome format $(SOURCES)

ts/lint:
	pnpm exec biome lint --write $(SOURCES)

ts/lint/check:
	pnpm exec biome lint --error-on-warnings $(SOURCES)

ts/build:
	pnpm run build

ts/test/unit:
	$(TS_UNIT_TEST_COMMAND)

ts/audit:
	pnpm audit --prod
