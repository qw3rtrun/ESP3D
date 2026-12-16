# PlatformIO post script: the ESP8266 core links printf/scanf float support
# into every image (-u _printf_float -u _scanf_float). The bridge formats no
# floats with them, so drop the flags to save flash. %f in a format string
# prints nothing without them: use integers.
Import("env")

flags = env["LINKFLAGS"]
for sym in ("_printf_float", "_scanf_float"):
    for i in range(len(flags) - 1):
        if flags[i] == "-u" and flags[i + 1] == sym:
            del flags[i : i + 2]
            break
