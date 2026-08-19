package db

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func NewPool(ctx context.Context, connString string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(connString)
	if err != nil {
		return nil, err
	}

	const maxWait = 30 * time.Second
	const retryDelay = 1 * time.Second

	deadlineCtx, cancel := context.WithTimeout(ctx, maxWait)
	defer cancel()

	start := time.Now()
	for {
		pool, err := pgxpool.NewWithConfig(deadlineCtx, cfg)
		if err == nil {
			return pool, nil
		}

		if time.Since(start) >= maxWait {
			return nil, err
		}

		select {
		case <-time.After(retryDelay):
			// retry
		case <-deadlineCtx.Done():
			return nil, deadlineCtx.Err()
		}
	}
}
