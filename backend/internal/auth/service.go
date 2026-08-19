package auth

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrInvalidCredentials = errors.New("invalid credentials")
)

type User struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	if pool == nil {
		return nil
	}
	return &Service{pool: pool}
}

func (s *Service) Signup(ctx context.Context, username, email, password string) (*User, string, error) {
	if s == nil || s.pool == nil {
		return nil, "", errors.New("auth service not available")
	}

	username = strings.TrimSpace(username)
	email = normalizeEmail(email)
	password = strings.TrimSpace(password)

	if username == "" || email == "" || password == "" {
		return nil, "", errors.New("username, email, and password are required")
	}
	if len(password) < 8 {
		return nil, "", errors.New("password must be at least 8 characters")
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, "", err
	}

	token, err := generateToken()
	if err != nil {
		return nil, "", err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, "", err
	}
	defer tx.Rollback(ctx)

	const insertUser = `
INSERT INTO users (username, email, password_hash, created_at, updated_at)
VALUES ($1, $2, $3, now(), now())
RETURNING id, username, email, created_at
`

	var u User
	if err := tx.QueryRow(ctx, insertUser, username, email, string(hash)).Scan(&u.ID, &u.Username, &u.Email, &u.CreatedAt); err != nil {
		return nil, "", err
	}

	const insertSession = `
INSERT INTO sessions (user_id, token, expires_at, created_at)
VALUES ($1, $2, now() + interval '30 days', now())
`
	if _, err := tx.Exec(ctx, insertSession, u.ID, token); err != nil {
		return nil, "", err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, "", err
	}

	return &u, token, nil
}

func (s *Service) Login(ctx context.Context, identifier, password string) (*User, string, error) {
	if s == nil || s.pool == nil {
		return nil, "", errors.New("auth service not available")
	}

	identifier = strings.TrimSpace(identifier)
	password = strings.TrimSpace(password)
	if identifier == "" || password == "" {
		return nil, "", ErrInvalidCredentials
	}

	const selectUser = `
SELECT id, username, email, password_hash, created_at
FROM users
WHERE username = $1 OR email = $2
`

	var (
		u        User
		hash     string
		emailVal string
	)

	row := s.pool.QueryRow(ctx, selectUser, identifier, normalizeEmail(identifier))
	if err := row.Scan(&u.ID, &u.Username, &emailVal, &hash, &u.CreatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, "", ErrInvalidCredentials
		}
		return nil, "", err
	}
	u.Email = emailVal

	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		return nil, "", ErrInvalidCredentials
	}

	token, err := generateToken()
	if err != nil {
		return nil, "", err
	}

	const insertSession = `
INSERT INTO sessions (user_id, token, expires_at, created_at)
VALUES ($1, $2, now() + interval '30 days', now())
`
	if _, err := s.pool.Exec(ctx, insertSession, u.ID, token); err != nil {
		return nil, "", err
	}

	return &u, token, nil
}

func (s *Service) Logout(ctx context.Context, token string) error {
	if s == nil || s.pool == nil {
		return errors.New("auth service not available")
	}
	token = strings.TrimSpace(token)
	if token == "" {
		return nil
	}
	const deleteSession = `DELETE FROM sessions WHERE token = $1`
	_, err := s.pool.Exec(ctx, deleteSession, token)
	return err
}

func (s *Service) GetUserByToken(ctx context.Context, token string) (*User, error) {
	if s == nil || s.pool == nil {
		return nil, errors.New("auth service not available")
	}
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, ErrInvalidCredentials
	}

	const q = `
SELECT u.id, u.username, u.email, u.created_at
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token = $1
  AND s.expires_at > now()
LIMIT 1
`

	var u User
	if err := s.pool.QueryRow(ctx, q, token).Scan(&u.ID, &u.Username, &u.Email, &u.CreatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}

	return &u, nil
}

func generateToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}
