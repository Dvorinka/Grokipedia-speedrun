# Build stage
FROM golang:1.22-alpine AS builder

WORKDIR /app

# Pre-copy go.mod/go.sum to leverage Docker layer caching
COPY go.mod go.sum ./
RUN go mod download

# Copy the rest of the backend source
COPY . .

# Build the API binary
RUN CGO_ENABLED=0 GOOS=linux go build -o /bin/api ./cmd/api

# Runtime stage
FROM alpine:3.19

WORKDIR /app

RUN apk add --no-cache \
    ca-certificates \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ttf-freefont

COPY --from=builder /bin/api /app/api

EXPOSE 8080
ENV PORT=8080
ENV CHROME_BIN=/usr/bin/chromium-browser
ENV GOOGLE_CHROME_SHIM=/usr/bin/chromium-browser

CMD ["/app/api"]
