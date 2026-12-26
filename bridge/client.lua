-- Bridge - client-side framework helpers.

Bridge = {}

DdevFarm = {
    harvestBusy = false,
    streak = 0,
    streakAt = 0,
}

local function DetectFramework()
    if Bridge.Framework then return Bridge.Framework end

    if GetResourceState('qbx_core') == 'started' then
        Bridge.Framework = 'qbx'
    elseif GetResourceState('qb-core') == 'started' then
        Bridge.Framework = 'qb'
    elseif GetResourceState('es_extended') == 'started' then
        Bridge.Framework = 'esx'
    end

    return Bridge.Framework
end

function Bridge.GetFrameworkName()
    return DetectFramework() or 'none'
end

function Bridge.GetPlayerData()
    DetectFramework()
    if Bridge.Framework == 'qbx' then
        return exports['qbx_core']:GetPlayerData() or {}
    elseif Bridge.Framework == 'qb' then
        local QBCore = exports['qb-core']:GetCoreObject()
        local Player = QBCore.Functions.GetPlayer(PlayerId())
        return Player and Player.PlayerData or {}
    elseif Bridge.Framework == 'esx' then
        local ESX = exports['es_extended']:getSharedObject()
        return ESX.GetPlayerData() or {}
    end
    return {}
end

function Bridge.Notify(message, type)
    if GetResourceState('ox_lib') ~= 'started' then return end

    pcall(function()
        lib.notify({
            type = type or 'inform',
            description = message,
        })
    end)
end
