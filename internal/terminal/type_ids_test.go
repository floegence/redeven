package terminal

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestTerminalRPCTypeIDsAreUnique(t *testing.T) {
	typeIDs := map[uint32]string{}
	for name, typeID := range map[string]uint32{
		"session create":            TypeID_TERMINAL_SESSION_CREATE,
		"session list":              TypeID_TERMINAL_SESSION_LIST,
		"history":                   TypeID_TERMINAL_HISTORY,
		"clear":                     TypeID_TERMINAL_CLEAR,
		"session delete":            TypeID_TERMINAL_SESSION_DELETE,
		"name update":               TypeID_TERMINAL_NAME_UPDATE,
		"sessions changed":          TypeID_TERMINAL_SESSIONS_CHANGED,
		"foreground command update": TypeID_TERMINAL_FOREGROUND_COMMAND_UPDATE,
		"output activity update":    TypeID_TERMINAL_OUTPUT_ACTIVITY_UPDATE,
		"execution context update":  TypeID_TERMINAL_EXECUTION_CONTEXT_UPDATE,
		"semantic work update":      TypeID_TERMINAL_WORK_STATE_UPDATE,
		"view list":                 TypeID_TERMINAL_VIEW_LIST,
		"view put":                  TypeID_TERMINAL_VIEW_PUT,
		"view delete":               TypeID_TERMINAL_VIEW_DELETE,
		"views changed":             TypeID_TERMINAL_VIEWS_CHANGED,
		"views update":              TypeID_TERMINAL_VIEWS_UPDATE,
		"group list":                TypeID_TERMINAL_GROUP_LIST,
		"group create":              TypeID_TERMINAL_GROUP_CREATE,
		"group update":              TypeID_TERMINAL_GROUP_UPDATE,
		"group delete":              TypeID_TERMINAL_GROUP_DELETE,
		"session move":              TypeID_TERMINAL_SESSION_MOVE,
		"session set title":         TypeID_TERMINAL_SESSION_SET_TITLE,
		"group catalog changed":     TypeID_TERMINAL_GROUP_CATALOG_CHANGED,
		"group reorder":             TypeID_TERMINAL_GROUP_REORDER,
	} {
		if previous, exists := typeIDs[typeID]; exists {
			t.Fatalf("terminal RPC Type ID %d is shared by %q and %q", typeID, previous, name)
		}
		typeIDs[typeID] = name
	}

	if TypeID_TERMINAL_OUTPUT_ACTIVITY_UPDATE != 2014 {
		t.Fatalf("output activity Type ID = %d, want 2014", TypeID_TERMINAL_OUTPUT_ACTIVITY_UPDATE)
	}
	if TypeID_TERMINAL_EXECUTION_CONTEXT_UPDATE != 2015 {
		t.Fatalf("execution context Type ID = %d, want 2015", TypeID_TERMINAL_EXECUTION_CONTEXT_UPDATE)
	}
	if TypeID_TERMINAL_WORK_STATE_UPDATE != 2016 {
		t.Fatalf("semantic work Type ID = %d, want 2016", TypeID_TERMINAL_WORK_STATE_UPDATE)
	}
	if TypeID_TERMINAL_CLEAR != 2008 {
		t.Fatalf("semantic clear Type ID = %d, want 2008", TypeID_TERMINAL_CLEAR)
	}
	if got, want := TypeID_TERMINAL_GROUP_LIST, uint32(2017); got != want {
		t.Fatalf("group list Type ID = %d, want %d", got, want)
	}
	if got, want := TypeID_TERMINAL_GROUP_CATALOG_CHANGED, uint32(2022); got != want {
		t.Fatalf("group catalog notification Type ID = %d, want %d", got, want)
	}
	if got, want := TypeID_TERMINAL_GROUP_REORDER, uint32(2023); got != want {
		t.Fatalf("group reorder Type ID = %d, want %d", got, want)
	}
}

func TestOutputActivityRPCTypeIDIsGloballyUnique(t *testing.T) {
	repoRoot := filepath.Clean(filepath.Join("..", ".."))
	internalRoot := filepath.Join(repoRoot, "internal")
	locations := make([]string, 0, 1)
	files := token.NewFileSet()

	err := filepath.WalkDir(internalRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}

		file, err := parser.ParseFile(files, path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, func(node ast.Node) bool {
			spec, ok := node.(*ast.ValueSpec)
			if !ok {
				return true
			}
			for index, name := range spec.Names {
				if !strings.Contains(strings.ToLower(name.Name), "typeid") || index >= len(spec.Values) {
					continue
				}
				literal, ok := spec.Values[index].(*ast.BasicLit)
				if !ok || literal.Kind != token.INT {
					continue
				}
				value, err := strconv.ParseUint(literal.Value, 0, 32)
				if err == nil && uint32(value) == TypeID_TERMINAL_OUTPUT_ACTIVITY_UPDATE {
					position := files.Position(name.Pos())
					locations = append(locations, position.String()+" "+name.Name)
				}
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatalf("scan global RPC Type IDs: %v", err)
	}
	if len(locations) != 1 {
		t.Fatalf("RPC Type ID %d declarations = %v, want only terminal output activity", TypeID_TERMINAL_OUTPUT_ACTIVITY_UPDATE, locations)
	}
}

func TestContextWorkAndGroupRPCTypeIDsAreGloballyUnique(t *testing.T) {
	repoRoot := filepath.Clean(filepath.Join("..", ".."))
	internalRoot := filepath.Join(repoRoot, "internal")
	targets := map[uint32]string{
		TypeID_TERMINAL_VIEW_LIST:                "terminal view list",
		TypeID_TERMINAL_VIEW_PUT:                 "terminal view put",
		TypeID_TERMINAL_VIEW_DELETE:              "terminal view delete",
		TypeID_TERMINAL_VIEWS_CHANGED:            "terminal views changed",
		TypeID_TERMINAL_VIEWS_UPDATE:             "terminal views update",
		TypeID_TERMINAL_EXECUTION_CONTEXT_UPDATE: "terminal execution context",
		TypeID_TERMINAL_WORK_STATE_UPDATE:        "terminal semantic work state",
		TypeID_TERMINAL_GROUP_LIST:               "terminal group list",
		TypeID_TERMINAL_GROUP_CREATE:             "terminal group create",
		TypeID_TERMINAL_GROUP_UPDATE:             "terminal group update",
		TypeID_TERMINAL_GROUP_DELETE:             "terminal group delete",
		TypeID_TERMINAL_SESSION_MOVE:             "terminal session move",
		TypeID_TERMINAL_SESSION_SET_TITLE:        "terminal session set title",
		TypeID_TERMINAL_GROUP_CATALOG_CHANGED:    "terminal group catalog notification",
		TypeID_TERMINAL_GROUP_REORDER:            "terminal group reorder",
	}
	locations := map[uint32][]string{}
	files := token.NewFileSet()

	err := filepath.WalkDir(internalRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || filepath.Ext(path) != ".go" || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		file, err := parser.ParseFile(files, path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, func(node ast.Node) bool {
			spec, ok := node.(*ast.ValueSpec)
			if !ok {
				return true
			}
			for index, name := range spec.Names {
				if !strings.Contains(strings.ToLower(name.Name), "typeid") || index >= len(spec.Values) {
					continue
				}
				literal, ok := spec.Values[index].(*ast.BasicLit)
				if !ok || literal.Kind != token.INT {
					continue
				}
				value, err := strconv.ParseUint(literal.Value, 0, 32)
				if err != nil {
					continue
				}
				typeID := uint32(value)
				if _, tracked := targets[typeID]; tracked {
					locations[typeID] = append(locations[typeID], files.Position(name.Pos()).String()+" "+name.Name)
				}
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatalf("scan global RPC Type IDs: %v", err)
	}
	for typeID, owner := range targets {
		if len(locations[typeID]) != 1 {
			t.Fatalf("RPC Type ID %d declarations = %v, want only %s", typeID, locations[typeID], owner)
		}
	}
}
