// Chrome starts a new process per connection. Keep the macOS Native Messaging
// entry point independent of the Runtime, its embedded UI and provider stack.
package main

import (
	"context"
	"os"

	"github.com/floegence/redeven/internal/browserbridge"
)

func main() {
	if len(os.Args) != 4 || os.Args[1] != "browser-bridge" {
		os.Exit(2)
	}
	if err := browserbridge.Forward(context.Background(), os.Args[2], os.Args[3], os.Stdin, os.Stdout); err != nil {
		os.Exit(1)
	}
}
