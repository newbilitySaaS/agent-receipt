"""Check the assigned Colab runtime before spending units on setup."""

import csv
import os
import re
import subprocess

RATES = {"L4": 2.73, "A100": 9.59, "T4": 1.07, "G4": 8.90}


def check_gpu():
    print("Estimated CU/hour (verify in Colab Resources):",
          " | ".join(f"{card} ~{rate:.2f}" for card, rate in RATES.items()))
    try:
        output = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            text=True, timeout=10, stderr=subprocess.DEVNULL,
        )
        [(name, memory)] = csv.reader(output.splitlines(), skipinitialspace=True)
        vram = int(memory)
        ram = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30
    except (OSError, ValueError, subprocess.SubprocessError, csv.Error):
        print("Cannot verify a single GPU and RAM - disconnect now to save units")
        return False

    card = next((key for key in RATES if re.search(rf"\b{key}\b", name, re.I)), None)
    if "RTX PRO 6000 Blackwell" in name:
        card = "G4"
    rate = f"~{RATES[card]:.2f} CU/hour" if card else "unknown rate"
    print(f"{name}: {vram} MiB VRAM, {ram:.1f} GiB system RAM, {rate}")
    if not re.fullmatch(r"(NVIDIA )?L4", name.strip(), re.I):
        print("Wrong GPU - disconnect now to save units")
    elif vram < 22000 or ram < 40:
        print("Need 22000 MiB VRAM and 40 GiB system RAM - disconnect now to save units")
    else:
        print("OK - L4 and memory checks passed")
        return True
    return False


if __name__ == "__main__":
    raise SystemExit(0 if check_gpu() else 1)
