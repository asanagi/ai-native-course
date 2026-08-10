// Package services holds the business logic. Handlers stay thin and delegate
// here. In Lesson 2.5 this layer talks to Firestore; here it is deliberately
// simple so the wiring is the focus.
package services

import "fmt"

// Greeter produces greetings.
type Greeter struct{}

// NewGreeter constructs a Greeter. A real service would take its dependencies
// here (and they'd be wired by hand in main.go).
func NewGreeter() *Greeter {
	return &Greeter{}
}

// Greet returns a greeting for name, defaulting to "World".
func (g *Greeter) Greet(name string) string {
	if name == "" {
		name = "World"
	}
	return fmt.Sprintf("Hello, %s — from the Go backend!", name)
}
