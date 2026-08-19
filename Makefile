.PHONY: backend-run backend-test infra-up infra-down

backend-run:
	cd backend && go run ./cmd/api

backend-test:
	cd backend && go test ./...

infra-up:
	docker compose -f infra/docker-compose.yml up -d

infra-down:
	docker compose -f infra/docker-compose.yml down
