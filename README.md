# maps-mcp

MCP-сервер карт по России для любого агента: Яндекс Карты (бесплатные API) и OpenStreetMap.

Сервер собран из модулей. Модуль можно выключить — пропадут только его инструменты, а агент узнает об этом из инструмента `maps_status`.

Устройство, решения и план — в [DESIGN.md](DESIGN.md).

## Установка

Нужен [bun](https://bun.sh) 1.4 или новее.

```bash
git clone <адрес> maps-mcp && cd maps-mcp
bun install
cp .env.example .env
bun run check          # какие модули и инструменты включены
```

## Подключение к агенту

Сервер работает через stdio. Команда запуска:

```bash
bun --no-env-file /абсолютный/путь/maps-mcp/src/index.ts
```

| Клиент | Как подключить |
|---|---|
| Claude Code | `claude mcp add maps -- bun --no-env-file "$PWD/src/index.ts"` |
| Codex | `codex mcp add maps -- bun --no-env-file "$PWD/src/index.ts"` |
| Клиенты с JSON-конфигом (Cursor, Claude Desktop и другие) | `{"mcpServers": {"maps": {"command": "bun", "args": ["--no-env-file", "/абсолютный/путь/maps-mcp/src/index.ts"]}}}` |

- **`--no-env-file` обязателен.** Без него bun подхватит `.env` из папки, откуда клиент запустил сервер, и тот перекроет настройки сервера.
- **Если клиент не находит `bun`**, укажите полный путь из `which bun`. Графические клиенты часто не видят `PATH` оболочки.

## Настройка

Настройки лежат в `.env` рядом с `package.json`, описание каждой — в [.env.example](.env.example). Переменные окружения из конфига клиента важнее `.env`.

## Разработка

```bash
bun test               # тесты
bun run typecheck      # проверка типов
bun run check          # отчёт о модулях и инструментах
```
