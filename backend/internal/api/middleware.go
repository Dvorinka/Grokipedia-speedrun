package api

import (
	"context"
	"net/http"

	"grokipedia-backend/internal/auth"
)

// contextKey is a private type to avoid collisions with other context keys.
type contextKey string

const currentUserContextKey contextKey = "current_user"

// withCurrentUser is a chi middleware that, when a valid session token is
// present, loads the corresponding user and attaches it to the request
// context. Handlers can retrieve it via currentUserFromContext.
func (a *API) withCurrentUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a == nil || a.auth == nil {
			next.ServeHTTP(w, r)
			return
		}

		token := getTokenFromRequest(r)
		if token == "" {
			next.ServeHTTP(w, r)
			return
		}

		ctx := r.Context()
		user, err := a.auth.GetUserByToken(ctx, token)
		if err != nil {
			// Invalid/expired tokens are treated as anonymous.
			next.ServeHTTP(w, r)
			return
		}

		ctx = context.WithValue(ctx, currentUserContextKey, user)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func currentUserFromContext(ctx context.Context) *auth.User {
	if ctx == nil {
		return nil
	}
	v := ctx.Value(currentUserContextKey)
	if v == nil {
		return nil
	}
	user, ok := v.(*auth.User)
	if !ok {
		return nil
	}
	return user
}
