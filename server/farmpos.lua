-- Server - harvest node positions in the database (legacy farmpos files imported once).

FarmPos = {}

local store = {}
local cleared = {}
local loaded = false

local function FileName(crop)
    return ('farmpos_%s.lua'):format(crop)
end

-- Legacy placement files used to live in the resource root. They are parsed
-- once during seeding so existing placements survive the move to the database.
local function ParseLegacyFile(crop)
    local content = LoadResourceFile(GetCurrentResourceName(), FileName(crop))
    if not content then return {}, false end

    local points = {}

    for x, y, z, h in content:gmatch(
        'vector3%(%s*([-%d%.]+)%s*,%s*([-%d%.]+)%s*,%s*([-%d%.]+)%s*%).-heading%s*=%s*([-%d%.]+)'
    ) do
        local px, py, pz = tonumber(x), tonumber(y), tonumber(z)

        if px and py and pz then
            points[#points + 1] = {
                x = px,
                y = py,
                z = pz,
                h = tonumber(h) or 0.0,
            }
        end
    end

    return points, true
end

local function MetaGet(key)
    local row = MySQL.single.await('SELECT v FROM ddev_farm_meta WHERE k = ?', { key })
    if not row then return nil end
    return row.v == 'true' or row.v == '1'
end

local function MetaSet(key, value)
    MySQL.update.await(
        'INSERT INTO ddev_farm_meta (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
        { key, value }
    )
end

local function MetaDelete(key)
    MySQL.update.await('DELETE FROM ddev_farm_meta WHERE k = ?', { key })
end

local function InsertNodeRow(point)
    MySQL.insert.await(
        'INSERT INTO ddev_farm_nodes (node_key, crop, x, y, z, heading, charges, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE node_key = node_key',
        { point.key, point.crop, point.x, point.y, point.z, point.h or 0.0, point.charges or 3, os.time() }
    )
end

local function RefreshCleared()
    cleared = {}

    local rows = MySQL.query.await(
        "SELECT k FROM ddev_farm_meta WHERE k LIKE 'nodes.cleared.%'"
    ) or {}

    for _, row in ipairs(rows) do
        local crop = row.k:match('^nodes%.cleared%.(.+)$')
        if crop then cleared[crop] = true end
    end
end

local function RefreshStore()
    store = {}

    local rows = MySQL.query.await(
        'SELECT node_key, crop, x, y, z, heading, charges FROM ddev_farm_nodes ORDER BY id ASC'
    ) or {}

    for _, row in ipairs(rows) do
        store[row.crop] = store[row.crop] or {}
        store[row.crop][#store[row.crop] + 1] = {
            id = row.node_key,
            x = tonumber(row.x) or 0.0,
            y = tonumber(row.y) or 0.0,
            z = tonumber(row.z) or 0.0,
            h = tonumber(row.heading) or 0.0,
            charges = tonumber(row.charges) or 3,
        }
    end
end

local function SeedIfNeeded()
    if MetaGet('nodes.seeded') then return end

    for _, zone in ipairs(Config.HarvestZones or {}) do
        local legacy, hasLegacy = ParseLegacyFile(zone.crop)

        if hasLegacy then
            if #legacy == 0 then
                MetaSet('nodes.cleared.' .. zone.crop, 'true')
            end

            for i, p in ipairs(legacy) do
                InsertNodeRow({
                    key = ('node_%s_%d'):format(zone.crop, i),
                    crop = zone.crop,
                    x = p.x, y = p.y, z = p.z, h = p.h,
                    charges = 3,
                })
            end
        else
            for i, node in ipairs(zone.nodes or {}) do
                InsertNodeRow({
                    key = node.id or ('node_%s_%d'):format(zone.crop, i),
                    crop = zone.crop,
                    x = node.coords.x, y = node.coords.y, z = node.coords.z,
                    h = node.heading or 0.0,
                    charges = node.charges or 3,
                })
            end
        end
    end

    MetaSet('nodes.seeded', 'true')
end

function FarmPos.Load()
    MySQL.query.await([[CREATE TABLE IF NOT EXISTS ddev_farm_meta (
        k VARCHAR(64) NOT NULL PRIMARY KEY,
        v TEXT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4]])

    MySQL.query.await([[CREATE TABLE IF NOT EXISTS ddev_farm_nodes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        node_key VARCHAR(64) NOT NULL,
        crop VARCHAR(32) NOT NULL,
        x DOUBLE NOT NULL,
        y DOUBLE NOT NULL,
        z DOUBLE NOT NULL,
        heading DOUBLE NOT NULL DEFAULT 0,
        charges INT NOT NULL DEFAULT 3,
        created_at BIGINT NOT NULL DEFAULT 0,
        UNIQUE KEY uniq_node_key (node_key),
        KEY idx_crop (crop)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4]])

    SeedIfNeeded()
    RefreshStore()
    RefreshCleared()
    loaded = true

    local total = 0
    for _, list in pairs(store) do total = total + #list end
    print(('^2[ddev_farm]^7 Database nodes loaded: %d'):format(total))
end

function FarmPos.GetList(crop)
    return store[crop] or {}
end

function FarmPos.HasSavedPoints(crop)
    return store[crop] ~= nil and #store[crop] > 0
end

-- Legacy name kept for compatibility with older calls.
function FarmPos.HasFile(crop)
    return FarmPos.HasSavedPoints(crop)
end

function FarmPos.IsCleared(crop)
    return cleared[crop] == true
end

function FarmPos.Clear(crop)
    MySQL.update.await('DELETE FROM ddev_farm_nodes WHERE crop = ?', { crop })
    store[crop] = {}
    cleared[crop] = true
    MetaSet('nodes.cleared.' .. crop, 'true')
end

local function IsDuplicate(list, coords)
    for _, p in ipairs(list) do
        if math.abs(p.x - coords.x) < 0.5 and math.abs(p.y - coords.y) < 0.5 then
            return true
        end
    end

    return false
end

RegisterNetEvent('ddev_farm:recordFarmPos', function(crop, coords, heading)
    local src = source

    if not RequireFarmAdmin(src) then return end

    if type(crop) ~= 'string' or not Config.CropMap[crop] then
        return
    end

    if type(coords) ~= 'table' or type(coords.x) ~= 'number' or type(coords.y) ~= 'number' or type(coords.z) ~= 'number' then
        return
    end

    if not loaded then FarmPos.Load() end

    store[crop] = store[crop] or {}
    local list = store[crop]

    if IsDuplicate(list, coords) then
        TriggerClientEvent('ddev_farm:notify', src, ('This point is already saved: %s'):format(crop), 'error')
        return
    end

    local placeholderKey = ('node_%s_pending_%d'):format(crop, GetGameTimer())
    local insertId = MySQL.insert.await(
        'INSERT INTO ddev_farm_nodes (node_key, crop, x, y, z, heading, charges, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        { placeholderKey, crop, coords.x, coords.y, coords.z, tonumber(heading) or 0.0, 3, os.time() }
    )

    local nodeKey = placeholderKey
    if insertId and tonumber(insertId) and tonumber(insertId) > 0 then
        nodeKey = ('node_%s_%d'):format(crop, tonumber(insertId))
        MySQL.update.await(
            'UPDATE ddev_farm_nodes SET node_key = ? WHERE id = ?',
            { nodeKey, insertId }
        )
    end

    if cleared[crop] then
        cleared[crop] = nil
        MetaDelete('nodes.cleared.' .. crop)
    end

    list[#list + 1] = {
        id = nodeKey,
        x = coords.x,
        y = coords.y,
        z = coords.z,
        h = tonumber(heading) or 0.0,
        charges = 3,
    }

    TriggerClientEvent('ddev_farm:notify', src, ('%s: %d points saved'):format(crop, #list), 'success')

    print(('[ddev_farm] farmpos %s -> %d points (db)'):format(crop, #list))
end)
