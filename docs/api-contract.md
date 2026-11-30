# API Contract

> Agreed at the start of Stage 2. The frontend builds against this and the backend implements it.
> Any change: update this file and tell the team.

## Conventions
- Base URL:
- Format: JSON
- Error shape:
```json
{ "error": { "code": "", "message": "" } }
```

## Endpoints

### `METHOD /path`
**Purpose:**

**Request:**
```json
{}
```

**Response `200`:**
```json
{}
```

**Errors:**

---

## AI Interface Contract

> The single call the backend makes to the AI component. A mock implementation honouring this contract is committed first, then replaced by the real one.

**Function / endpoint:**

**Input:**
```json
{}
```

**Output:**
```json
{}
```

**Failure behaviour:** <!-- what is returned when the AI fails, is unsure, or detects unsafe input -->
