package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// setupTestEnvironment boots a transient in-memory httptest server with offline fakes.
func setupTestEnvironment() (*httptest.Server, func()) {
	store := NewMemoryProfileStore()
	server := NewUserServer(store)
	ts := httptest.NewServer(server)
	cleanup := func() {
		ts.Close()
	}
	return ts, cleanup
}

// TestGetProfile_TableDriven tests the user profile endpoint with table-driven cases.
func TestGetProfile_TableDriven(t *testing.T) {
	ts, cleanup := setupTestEnvironment()
	defer cleanup()

	tests := []struct {
		name           string
		authHeader     string
		expectedStatus int
		expectedBody   string
	}{
		{
			name:           "Valid Existing User",
			authHeader:     "Bearer usr_test_123",
			expectedStatus: http.StatusOK,
			expectedBody:   `"user_id":"usr_test_123"`,
		},
		{
			name:           "Missing Auth Header",
			authHeader:     "",
			expectedStatus: http.StatusUnauthorized,
			expectedBody:   "missing bearer token",
		},
		{
			name:           "Malformed Auth Header - Missing Bearer Prefix",
			authHeader:     "Basic dXNyX3Rlc3RfMTIz",
			expectedStatus: http.StatusUnauthorized,
			expectedBody:   "missing bearer token",
		},
		{
			name:           "Whitespace-Only User Token",
			authHeader:     "Bearer    ",
			expectedStatus: http.StatusBadRequest,
			expectedBody:   "empty token",
		},
		{
			name:           "Non-Existent User Record",
			authHeader:     "Bearer usr_non_existent",
			expectedStatus: http.StatusNotFound,
			expectedBody:   "user not found",
		},
	}

	client := ts.Client()

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, ts.URL+"/user.v1.UserService/GetProfile", nil)
			if err != nil {
				t.Fatalf("Failed to create request: %v", err)
			}

			if tc.authHeader != "" {
				req.Header.Set("Authorization", tc.authHeader)
			}

			resp, err := client.Do(req)
			if err != nil {
				t.Fatalf("Request failed: %v", err)
			}
			defer resp.Body.Close()

			if resp.StatusCode != tc.expectedStatus {
				t.Errorf("Expected status %d, got %d", tc.expectedStatus, resp.StatusCode)
			}

			body, err := io.ReadAll(resp.Body)
			if err != nil {
				t.Fatalf("Failed to read response body: %v", err)
			}

			if !strings.Contains(string(body), tc.expectedBody) {
				t.Errorf("Expected body to contain %q, got %q", tc.expectedBody, string(body))
			}
		})
	}
}
