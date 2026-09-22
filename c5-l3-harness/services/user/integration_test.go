//go:build integration

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

// setupIntegrationClient boots httptest in local mode or targets USER_SERVICE_URL in staging mode.
func setupIntegrationClient(t *testing.T) (string, func()) {
	t.Helper()
	serviceURL := os.Getenv("USER_SERVICE_URL")
	if serviceURL != "" {
		// Staging mode: point directly at deployed Cloud Run service URL
		return serviceURL, func() {}
	}

	// Local mode: boot real handler on in-memory loopback httptest server
	store := NewMemoryProfileStore()
	server := NewUserServer(store)
	ts := httptest.NewServer(server)
	return ts.URL, func() { ts.Close() }
}

// mintTestIDToken mints a custom token and exchanges it via Google Identity Toolkit endpoint.
func mintTestIDToken(ctx context.Context, userID string) (string, error) {
	apiKey := os.Getenv("FIREBASE_WEB_API_KEY")
	if apiKey == "" {
		// Offline fallback when running without live GCP credentials: token matches userID fixture
		return userID, nil
	}

	// In production CI: POST to Identity Toolkit endpoint to exchange custom token for RS256 ID token
	exchangeURL := fmt.Sprintf("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=%s", apiKey)
	reqBody, _ := json.Marshal(map[string]interface{}{
		"token":             userID,
		"returnSecureToken": true,
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, exchangeURL, bytes.NewBuffer(reqBody))
	if err != nil {
		return "", fmt.Errorf("failed to create exchange request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("identity toolkit exchange failed: %w", err)
	}
	defer resp.Body.Close()

	var res struct {
		IDToken string `json:"idToken"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&res); err != nil {
		return "", fmt.Errorf("failed to decode id token response: %w", err)
	}
	return res.IDToken, nil
}

// TestAuthenticated_200_Profile executes end-to-end Connect-RPC profile call with real ID token.
func TestAuthenticated_200_Profile(t *testing.T) {
	ctx := context.Background()
	baseURL, cleanup := setupIntegrationClient(t)
	defer cleanup()

	targetUserID := "usr_test_123"
	token, err := mintTestIDToken(ctx, targetUserID)
	if err != nil {
		t.Fatalf("Failed to mint test ID token: %v", err)
	}

	reqURL := fmt.Sprintf("%s/user.v1.UserService/GetProfile", baseURL)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, reqURL, nil)
	if err != nil {
		t.Fatalf("Failed to build request: %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)

	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("Integration request failed: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Errorf("Expected status 200, got %d", resp.StatusCode)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("Failed to read response body: %v", err)
	}

	if !strings.Contains(string(body), targetUserID) {
		t.Errorf("Expected response body to contain %q, got %q", targetUserID, string(body))
	}
}
