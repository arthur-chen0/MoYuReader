@echo off
cd /d "%~dp0"
set "GUI_PYW="
if exist ".venv\pyvenv.cfg" (
    for /f "tokens=1,* delims==" %%A in (.venv\pyvenv.cfg) do (
        for /f "tokens=* delims= " %%K in ("%%A") do (
            if /i "%%K"=="home" (
                for /f "tokens=* delims= " %%V in ("%%B") do set "GUI_PYW=%%V\pythonw.exe"
            )
        )
    )
)
if exist "%GUI_PYW%" (
    start "" /D "%~dp0" "%GUI_PYW%" "%~dp0launch_app.pyw" %*
) else if exist ".venv\Scripts\pythonw.exe" (
    start "" /D "%~dp0" ".venv\Scripts\pythonw.exe" "%~dp0launch_app.pyw" %*
) else (
    uv run --no-sync python -m novel_reader.desktop.main %*
)
