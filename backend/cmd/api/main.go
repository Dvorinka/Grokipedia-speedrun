package main

import (
	"net/http"
	"time"

	"grokipedia-backend/internal/api"
	"grokipedia-backend/pkg/config"
	"grokipedia-backend/pkg/logger"
)

func main() {
	log := logger.New()

	appCfg := config.Load()
	apiCfg := api.Config{
		GrokipediaBaseURL: appCfg.GrokipediaBaseURL,
		DatabaseURL:       appCfg.DatabaseURL,
		RedisAddr:         appCfg.RedisAddr,
		AllowedOrigins:    appCfg.AllowedOrigins,
		AdminMetricsToken: appCfg.AdminMetricsToken,
	}

	handler, err := api.NewRouter(apiCfg)
	if err != nil {
		log.Fatalf("failed to initialize API: %v", err)
	}

	addr := ":" + appCfg.Port
	server := &http.Server{
		Addr:         addr,
		Handler:      handler,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	log.Printf("starting Grokipedia API server on %s", addr)

	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server error: %v", err)
	}
}
