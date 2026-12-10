@echo off
rem Build the site and open a local preview in the browser.
rem Close this window to stop the preview.
title Our Debt Problem - local preview
cd /d "%~dp0"
py scripts\build_site.py --serve --open
if errorlevel 1 pause
