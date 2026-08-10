// Package handlers adapts the typed Connect RPC API to the business logic in
// services. Each handler is self-contained: its dependencies are wired by hand
// in main.go — no DI framework, no controller→service→repository layering.
// What you read is what runs.
package handlers

import (
	"context"

	"connectrpc.com/connect"

	appv1 "github.com/ai-native-course/c2-l3-backend/gen/go/app/v1"
	"github.com/ai-native-course/c2-l3-backend/services"
)

// GreetHandler implements appv1connect.GreetServiceHandler.
type GreetHandler struct {
	greeter *services.Greeter
}

// NewGreetHandler wires the handler's dependencies by hand.
func NewGreetHandler(greeter *services.Greeter) *GreetHandler {
	return &GreetHandler{greeter: greeter}
}

// SayHello handles the app.v1.GreetService/SayHello RPC.
func (h *GreetHandler) SayHello(
	_ context.Context,
	req *connect.Request[appv1.SayHelloRequest],
) (*connect.Response[appv1.SayHelloResponse], error) {
	message := h.greeter.Greet(req.Msg.GetName())
	return connect.NewResponse(&appv1.SayHelloResponse{
		Message: message,
	}), nil
}
