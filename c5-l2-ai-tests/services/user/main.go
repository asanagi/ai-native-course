package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

// Profile represents the user profile data model.
type Profile struct {
	UserID      string    `json:"user_id"`
	DisplayName string    `json:"display_name"`
	Email       string    `json:"email"`
	CreatedAt   time.Time `json:"created_at"`
}

// ProfileStore defines the data layer contract for user profiles.
type ProfileStore interface {
	GetProfile(ctx context.Context, userID string) (*Profile, error)
	UpdateProfile(ctx context.Context, profile *Profile) error
}

// MemoryProfileStore provides an in-memory implementation of ProfileStore for testing.
type MemoryProfileStore struct {
	profiles map[string]*Profile
}

// NewMemoryProfileStore initializes an in-memory store pre-populated with test fixtures.
func NewMemoryProfileStore() *MemoryProfileStore {
	return &MemoryProfileStore{
		profiles: map[string]*Profile{
			"usr_test_123": {
				UserID:      "usr_test_123",
				DisplayName: "Asanagi",
				Email:       "asanagi@lectory.dev",
				CreatedAt:   time.Now(),
			},
		},
	}
}

func (s *MemoryProfileStore) GetProfile(ctx context.Context, userID string) (*Profile, error) {
	p, ok := s.profiles[userID]
	if !ok {
		return nil, errors.New("not found")
	}
	return p, nil
}

func (s *MemoryProfileStore) UpdateProfile(ctx context.Context, profile *Profile) error {
	s.profiles[profile.UserID] = profile
	return nil
}

// UserServer handles user-related HTTP and RPC requests.
type UserServer struct {
	store ProfileStore
}

func NewUserServer(store ProfileStore) *UserServer {
	return &UserServer{store: store}
}

func (s *UserServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/health" {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("ok"))
		return
	}

	authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
	if authHeader == "" {
		http.Error(w, `{"code": "unauthenticated", "message": "missing bearer token"}`, http.StatusUnauthorized)
		return
	}

	if !strings.HasPrefix(strings.ToLower(authHeader), "bearer") {
		http.Error(w, `{"code": "unauthenticated", "message": "missing bearer token"}`, http.StatusUnauthorized)
		return
	}

	rawToken := strings.TrimSpace(authHeader[len("bearer"):])
	if rawToken == "" {
		http.Error(w, `{"code": "invalid_argument", "message": "empty token"}`, http.StatusBadRequest)
		return
	}
	userID := rawToken


	profile, err := s.store.GetProfile(r.Context(), userID)
	if err != nil {
		http.Error(w, `{"code": "not_found", "message": "user not found"}`, http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	fmt.Fprintf(w, `{"user_id":"%s","display_name":"%s","email":"%s"}`, profile.UserID, profile.DisplayName, profile.Email)
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8082"
	}

	store := NewMemoryProfileStore()
	server := NewUserServer(store)

	mux := http.NewServeMux()
	mux.Handle("/", server)

	log.Printf("User service listening on :%s", port)
	if err := http.ListenAndServe(":"+port, mux); err != nil {
		log.Fatalf("Server failed: %v", err)
	}
}
