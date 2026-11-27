package ai

// RPCDirection distinguishes request handlers from server notifications.
type RPCDirection string

const (
	RPCDirectionRequest RPCDirection = "request"
	RPCDirectionNotify  RPCDirection = "notify"
)

// RPCMethodContract is the canonical inventory for the AI RPC domain.
// Production session assembly and protocol parity tests consume this list so a
// declared capability cannot silently omit its server handler.
type RPCMethodContract struct {
	Method    string
	TypeID    uint32
	Direction RPCDirection
}

// RPCMethodInventory returns an immutable copy of the AI RPC contract.
func RPCMethodInventory() []RPCMethodContract {
	return []RPCMethodContract{
		{Method: "sendUserTurn", TypeID: TypeID_AI_SEND_USER_TURN, Direction: RPCDirectionRequest},
		{Method: "event", TypeID: TypeID_AI_EVENT_NOTIFY, Direction: RPCDirectionNotify},
		{Method: "listMessages", TypeID: TypeID_AI_MESSAGES_LIST, Direction: RPCDirectionRequest},
		{Method: "stopThread", TypeID: TypeID_AI_STOP_THREAD, Direction: RPCDirectionRequest},
		{Method: "submitRequestUserInputResponse", TypeID: TypeID_AI_SUBMIT_REQUEST_USER_INPUT_RESPONSE, Direction: RPCDirectionRequest},
		{Method: "listSideThreads", TypeID: TypeID_AI_LIST_SIDE_THREADS, Direction: RPCDirectionRequest},
		{Method: "openSideThread", TypeID: TypeID_AI_OPEN_SIDE_THREAD, Direction: RPCDirectionRequest},
		{Method: "deleteSideThread", TypeID: TypeID_AI_DELETE_SIDE_THREAD, Direction: RPCDirectionRequest},
		{Method: "startSideTurn", TypeID: TypeID_AI_START_SIDE_TURN, Direction: RPCDirectionRequest},
		{Method: "sendSideTurn", TypeID: TypeID_AI_SEND_SIDE_TURN, Direction: RPCDirectionRequest},
		{Method: "stopSideThread", TypeID: TypeID_AI_STOP_SIDE_THREAD, Direction: RPCDirectionRequest},
	}
}
