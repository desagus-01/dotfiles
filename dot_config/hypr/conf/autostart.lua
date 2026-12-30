hl.on("hyprland.start", function()
	hl.exec_cmd("awww-daemon --quiet")
	-- Use the same notification service as D-Bus, after importing the display.
	hl.exec_cmd("dbus-update-activation-environment --systemd WAYLAND_DISPLAY XDG_CURRENT_DESKTOP"
		.. " && systemctl --user start swaync.service")
	hl.exec_cmd("/usr/lib/polkit-gnome/polkit-gnome-authentication-agent-1")
	hl.exec_cmd("hypridle")
	hl.exec_cmd("hyprsunset")
	hl.exec_cmd("uxplay")
	hl.exec_cmd("~/.config/hypr/scripts/monitor_setup.sh")
end)
