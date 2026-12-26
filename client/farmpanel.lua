-- Client - /farmpanel player panel and nearest-ripe finder.

local finderBlip = nil
local finderNodeId = nil
local finderCoords = nil
local finderExpiresAt = 0

local function ClearFinder()
    if finderBlip and DoesBlipExist(finderBlip) then
        RemoveBlip(finderBlip)
    end

    finderBlip = nil
    finderNodeId = nil
    finderCoords = nil
    finderExpiresAt = 0
end

local function FinderBlipStyle(crop)
    for _, zone in ipairs(Config.HarvestZones or {}) do
        if zone.crop == crop and zone.blip then
            return zone.blip.sprite or 846, zone.blip.color or 2
        end
    end

    return 846, 2
end

local function FindNearestReadyPlant()
    local cfg = Config.Finder or {}

    if cfg.enabled == false then
        Bridge.Notify('Plant finder is disabled.', 'error')
        return false
    end

    local ped = cache.ped
    if not ped or ped == 0 then return false end

    local coords = GetEntityCoords(ped)
    local best = nil
    local bestDist2 = math.huge

    for _, node in ipairs(DdevFarm.nodes or {}) do
        local c = node.coords

        if c and node.harvestable and (node.chargesLeft or 0) > 0 then
            local dx, dy, dz = c.x - coords.x, c.y - coords.y, c.z - coords.z
            local dist2 = dx * dx + dy * dy + dz * dz

            if dist2 < bestDist2 then
                bestDist2 = dist2
                best = node
            end
        end
    end

    if not best then
        ClearFinder()
        Bridge.Notify(L('finderNone'), 'error')
        return false
    end

    ClearFinder()

    local sprite, color = FinderBlipStyle(best.crop)
    local blip = AddBlipForCoord(best.coords.x, best.coords.y, best.coords.z)

    if not blip or blip == 0 then return false end

    SetBlipSprite(blip, sprite)
    SetBlipColour(blip, color)
    SetBlipScale(blip, cfg.blipScale or 0.9)
    SetBlipDisplay(blip, 2)
    SetBlipAsShortRange(blip, false)
    SetBlipPriority(blip, 2)
    SetBlipRoute(blip, true)

    local crop = Config.CropMap[best.crop]
    local label = crop and crop.label or (best.crop or 'Plant')

    BeginTextCommandSetBlipName('STRING')
    AddTextComponentSubstringPlayerName(label)
    EndTextCommandSetBlipName(blip)

    finderBlip = blip
    finderNodeId = best.id
    finderCoords = best.coords
    finderExpiresAt = GetGameTimer() + (cfg.timeoutMs or 300000)

    Bridge.Notify(L('finderFound', label, math.floor(math.sqrt(bestDist2))), 'inform')
    return true
end

CreateThread(function()
    while true do
        Wait(500)

        if finderBlip then
            local cfg = Config.Finder or {}
            local arrived = false

            if finderCoords then
                local coords = GetEntityCoords(cache.ped)
                local dx, dy, dz = finderCoords.x - coords.x, finderCoords.y - coords.y, finderCoords.z - coords.z
                arrived = (dx * dx + dy * dy + dz * dz) <= ((cfg.arriveRadius or 5.0) ^ 2)
            end

            if arrived then
                Bridge.Notify(L('finderArrived'), 'success')
                ClearFinder()
            elseif GetGameTimer() > finderExpiresAt then
                ClearFinder()
            end
        end
    end
end)

AddEventHandler('onResourceStop', function(resource)
    if resource == GetCurrentResourceName() then
        ClearFinder()
    end
end)

RegisterCommand('farmpanel', function()
    if NUI.IsMarketOpen() or NUI.IsAdminOpen() or NUI.IsFarmOpen() then
        return
    end

    TriggerServerEvent('ddev_farm:openFarm')
end, false)

TriggerEvent('chat:addSuggestion', '/farmpanel', 'Open the Farm Panel (Level, Bonus Roadmap, Recent Sales)')

RegisterNetEvent('ddev_farm:farmData', function(data)
    if type(data) ~= 'table' then return end

    if type(data.prefs) == 'table' then
        Sounds.SetEnabled(data.prefs.sounds)
    end

    NUI.OpenFarm(data)
end)

RegisterNUICallback('closeFarm', function(_, cb)
    NUI.CloseFarm()
    cb({ ok = true })
end)

RegisterNUICallback('saveFarmPrefs', function(data, cb)
    TriggerServerEvent('ddev_farm:saveFarmPrefs', data and data.prefs)
    cb({ ok = true })
end)

RegisterNUICallback('findNearestPlant', function(_, cb)
    FindNearestReadyPlant()
    cb({ ok = true })
end)
