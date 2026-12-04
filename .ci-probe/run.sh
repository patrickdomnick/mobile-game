#!/usr/bin/env bash
DEBUG=pw:browser node .ci-probe/probe.cjs 2>&1 | grep -E '^\[|platform|ERROR|FATAL|Vulkan|vulkan' | grep -v -i 'dbus\|fontconfig\|cpufreq' | cut -c1-400
ls "$HOME/.cache/ms-playwright"
ls /usr/share/vulkan/icd.d 2>/dev/null
