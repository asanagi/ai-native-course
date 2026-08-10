// Command c2-l3-backend is the course's lean Go API (Lesson 2.3).
//
// The layout is flat on purpose — main, handlers, services — and
// dependencies are wired by hand below. There is no DI framework and no
// controller→service→repository layering: the wiring is explicit and
// compile-time-checked, so what you read is what runs.
package main

import (
	"log"
	"net/http"

	appv1connect "github.com/ai-native-course/c2-l3-backend/gen/go/app/v1/appv1connect"
	"github.com/ai-native-course/c2-l3-backend/handlers"
	"github.com/ai-native-course/c2-l3-backend/services"
)

func main() {
	// Manual dependency wiring — the "poor-man's injection" the lesson argues
	// for. Nothing is assembled by a framework at runtime.
	greeter := services.NewGreeter()
	greetHandler := handlers.NewGreetHandler(greeter)

	mux := http.NewServeMux()

	// Health check (Lesson 2.3, Segment 7).
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("ok"))
	})

	// Mount the typed Connect RPC endpoint. The generated constructor returns
	// the path and an http.Handler — the client gets a typed method, not a
	// hand-written fetch.
	mux.Handle(appv1connect.NewGreetServiceHandler(greetHandler))

	log.Println("listening on http://localhost:8080")
	log.Fatal(http.ListenAndServe(":8080", withCORS(mux)))
}

// withCORS lets the Lit dev server (a different origin) call the API. Connect
// speaks plain HTTP POST, so a few headers are all it takes.
func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Connect-Protocol-Version, Connect-Timeout-Ms")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
