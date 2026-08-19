package config

import "os"

type Config struct {
	Port              string
	GrokipediaBaseURL string
	DatabaseURL       string
	RedisAddr         string
	AllowedOrigins    string
	AdminMetricsToken string
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func Load() Config {
	return Config{
		Port:              getEnv("PORT", "8080"),
		GrokipediaBaseURL: getEnv("GROKIPEDIA_BASE_URL", "https://grokipedia.com"),
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		RedisAddr:         os.Getenv("REDIS_ADDR"),
		AllowedOrigins:    getEnv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"),
		AdminMetricsToken: getEnv("ADMIN_METRICS_TOKEN", ""),
	}
}
