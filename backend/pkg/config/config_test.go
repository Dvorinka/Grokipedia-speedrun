package config

import (
	"os"
	"testing"
)

func TestLoad_Defaults(t *testing.T) {
	for _, k := range []string{"PORT", "GROKIPEDIA_BASE_URL", "DATABASE_URL", "REDIS_ADDR", "ALLOWED_ORIGINS", "ADMIN_METRICS_TOKEN"} {
		t.Setenv(k, "")
	}
	cfg := Load()
	if cfg.Port != "8080" {
		t.Errorf("Port = %q, want 8080", cfg.Port)
	}
	if cfg.GrokipediaBaseURL != "https://grokipedia.com" {
		t.Errorf("GrokipediaBaseURL = %q, want https://grokipedia.com", cfg.GrokipediaBaseURL)
	}
	if cfg.DatabaseURL != "" {
		t.Errorf("DatabaseURL = %q, want empty", cfg.DatabaseURL)
	}
	if cfg.AllowedOrigins == "" {
		t.Error("AllowedOrigins default should not be empty")
	}
}

func TestLoad_Overrides(t *testing.T) {
	t.Setenv("PORT", "9090")
	t.Setenv("DATABASE_URL", "postgres://u:p@host:5432/db")
	t.Setenv("REDIS_ADDR", "redis:6379")
	t.Setenv("ALLOWED_ORIGINS", "https://example.com")
	cfg := Load()
	if cfg.Port != "9090" {
		t.Errorf("Port = %q, want 9090", cfg.Port)
	}
	if cfg.DatabaseURL != "postgres://u:p@host:5432/db" {
		t.Errorf("DatabaseURL = %q", cfg.DatabaseURL)
	}
	if cfg.RedisAddr != "redis:6379" {
		t.Errorf("RedisAddr = %q", cfg.RedisAddr)
	}
	if cfg.AllowedOrigins != "https://example.com" {
		t.Errorf("AllowedOrigins = %q", cfg.AllowedOrigins)
	}
}

func TestGetEnv(t *testing.T) {
	if v := getEnv("NONEXISTENT_KEY_XYZ", "fallback"); v != "fallback" {
		t.Errorf("getEnv fallback = %q", v)
	}
	os.Setenv("GROKIPEDIA_TEST_KEY", "value")
	defer os.Unsetenv("GROKIPEDIA_TEST_KEY")
	if v := getEnv("GROKIPEDIA_TEST_KEY", "fallback"); v != "value" {
		t.Errorf("getEnv = %q, want value", v)
	}
	// Empty string should fall back.
	os.Setenv("GROKIPEDIA_TEST_KEY", "")
	if v := getEnv("GROKIPEDIA_TEST_KEY", "fallback"); v != "fallback" {
		t.Errorf("getEnv empty = %q, want fallback", v)
	}
}
