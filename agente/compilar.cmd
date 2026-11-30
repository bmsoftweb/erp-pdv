@echo off
rem Compila o BMsoft Impressao com o compilador C# que ja vem no Windows (.NET Framework 4): nao precisa instalar nada.
rem Sai em public\agente\BMImpressao.exe, que o PDV oferece no menu Mais.
setlocal
set F=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
set M=%WINDIR%\System32\WinMetadata
cd /d "%~dp0"
"%F%\csc.exe" -nologo -optimize -target:winexe -win32icon:icone.ico -out:..\public\agente\BMImpressao.exe ^
  -r:"%F%\System.Runtime.dll" -r:"%F%\System.Runtime.WindowsRuntime.dll" -r:System.Drawing.dll -r:System.Windows.Forms.dll -r:Microsoft.VisualBasic.dll ^
  -r:"%M%\Windows.Foundation.winmd" -r:"%M%\Windows.Data.winmd" -r:"%M%\Windows.Storage.winmd" ^
  BMImpressao.cs
