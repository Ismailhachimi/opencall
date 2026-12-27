.DEFAULT_GOAL := help
.PHONY: help demo demo-remove dokploy env up dev down logs ps check e2e e2e-slow e2e-up e2e-down screenshots
help:      ## Show this list
	@grep -E '^[a-z0-9-]+:.*##' Makefile | sed -E 's/^([a-z0-9-]+):.*## /\1\t/' | expand -t 14
env:       ## Create .env with random secrets
	@./scripts/make-env.sh
up: env    ## Build and start everything
	docker compose up -d --build --wait
	@echo "OpenCall is ready: $$(grep '^APP_URL=' .env | cut -d= -f2-)"
dev: env   ## Same, and rebuild an app when its code changes
	docker compose up --build --watch
down:      ## Stop. Data stays in Docker volumes
	docker compose down
logs:      ## Follow the logs of our three apps
	docker compose logs -f --tail 100 api media web
ps:        ## Show what is running
	docker compose ps
demo:      ## Fill an invented organization on this machine, to see the screens with data (DEMO_LANGUAGE=fr for French)
	docker compose exec -T -e DEMO_PASSWORD="$$DEMO_PASSWORD" -e DEMO_LANGUAGE="$$DEMO_LANGUAGE" api node dist/demo/demo.js
demo-remove: ## Delete that organization
	docker compose exec -T api node dist/demo/demo.js --remove
dokploy:   ## Rebuild compose.dokploy.yaml after a change in compose.yaml
	@./scripts/make-dokploy.sh
check:     ## Types, lint and unit tests
	pnpm turbo run typecheck test && pnpm lint
	@cp compose.dokploy.yaml .dokploy.before && ./scripts/make-dokploy.sh >/dev/null && cmp -s .dokploy.before compose.dokploy.yaml; r=$$?; rm -f .dokploy.before; [ $$r -eq 0 ] || { echo "compose.dokploy.yaml was out of date: it is rebuilt now"; exit 1; }
E2E = docker compose -p opencall-e2e --env-file tests/e2e/e2e.env
e2e-up:    ## Start the isolated test stack
	$(E2E) up -d --build --wait
e2e: e2e-up ## Real calls through the carrier simulator
	pnpm e2e
e2e-slow: e2e-up ## Same, with services as slow as on GitHub. Before every push
	for c in api:0.6 web:0.6 egress:0.8 livekit:0.5 postgres:0.4 sip:0.4 media:0.4; do docker update --cpus $${c#*:} opencall-e2e-$${c%%:*}-1 >/dev/null || exit 1; done
	CI=1 pnpm e2e
screenshots: export DEMO_PASSWORD = pictures-only
screenshots: e2e-up ## Take the pictures of the docs again
	$(E2E) exec -T -e DEMO_PASSWORD api node dist/demo/demo.js
	$(E2E) restart api
	$(E2E) up -d --wait
	SCREENSHOTS=$(CURDIR)/docs/images pnpm --filter @opencall/e2e exec playwright test screenshots --project calls
e2e-down:  ## Delete the test stack and its data
	$(E2E) down -v
