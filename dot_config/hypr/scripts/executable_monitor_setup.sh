#!/usr/bin/env bash
set -euo pipefail

external_output="DP-4"
workspace_source="$HOME/.config/waybar/custom_workspaces.json"
workspace_runtime="$HOME/.cache/waybar/custom_workspaces.json"

external_connected() {
    local status
    for status in /sys/class/drm/*-"$external_output"/status; do
        [[ -e "$status" ]] || continue
        [[ "$(<"$status")" == "connected" ]] && return 0
    done

    return 1
}

write_runtime_workspace_config() {
    if external_connected; then
        # Docked: match the PC style and show workspace numbers on Waybar.
        sed '0,/"format": "{windows}",/s//"format": "{name}: {windows}",/' \
            "$workspace_source" >"$1"
    else
        # Laptop only: keep the workspace icons/windows without numeric labels.
        cp "$workspace_source" "$1"
    fi
}

mkdir -p "$(dirname "$workspace_runtime")"

# Serialize monitor events and skip repeats with the same workspace format.
exec 9>"$workspace_runtime.lock"
flock 9
if [[ ${1:-} == --hotplug ]]; then
    sleep 0.2
    write_runtime_workspace_config "$workspace_runtime.new"
    if cmp -s "$workspace_runtime.new" "$workspace_runtime"; then
        rm -f "$workspace_runtime.new"
        exit 0
    fi
    # Rebuild the laptop's workspace rules only when docking changes.
    hyprctl reload
    mv "$workspace_runtime.new" "$workspace_runtime"
else
    write_runtime_workspace_config "$workspace_runtime"
fi

if pkill -x waybar; then
    sleep 0.2
fi
exec 9>&-
exec waybar \
    -c "$HOME/.config/waybar/themes/gus-config/config" \
    -s "$HOME/.config/waybar/themes/gus-config/colored/style.css"
