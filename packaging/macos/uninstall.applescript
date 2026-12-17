-- Removes PDF Studio from this Mac. The installer puts it in Applications as
-- "Uninstall PDF Studio", and the app runs the same script from its Preferences.

property appPath : "/Applications/PDF Studio.app"

on isRunning()
	try
		do shell script "/usr/bin/pgrep -x pdf-studio"
		return true
	on error
		return false
	end try
end isRunning

on run
	-- When the app started this script it is just about to quit.
	repeat 20 times
		if not isRunning() then exit repeat
		delay 0.5
	end repeat

	activate
	set question to "Uninstall PDF Studio?" & return & return & "The app and its document converter will be removed. Your PDFs and other documents are not touched."
	set choice to button returned of (display dialog question with title "Uninstall PDF Studio" buttons {"Cancel", "Uninstall, keep settings", "Uninstall everything"} default button "Cancel" cancel button "Cancel" with icon caution)

	repeat while isRunning()
		display dialog "PDF Studio is still open. Save your work and quit it, then choose Continue." with title "Uninstall PDF Studio" buttons {"Cancel", "Continue"} default button "Continue" cancel button "Cancel" with icon caution
	end repeat

	-- Parts owned by the system need an administrator's password.
	set systemParts to {appPath, "/Applications/Uninstall PDF Studio.app", "/Library/Application Support/PDF Studio"}
	set command to "/bin/rm -rf"
	repeat with part in systemParts
		set command to command & " " & quoted form of part
	end repeat
	set command to command & "; for id in com.pdfstudio.desktop.app com.pdfstudio.desktop.converter; do /usr/sbin/pkgutil --forget $id >/dev/null 2>&1 || true; done"
	do shell script command with prompt "PDF Studio needs your password to uninstall." with administrator privileges

	-- Parts in the user's own Library.
	set library to (POSIX path of (path to library folder from user domain))
	set userParts to {"Application Support/com.pdfstudio.desktop/converter", "Application Support/com.pdfstudio.desktop/libreoffice-profile", "Caches/com.pdfstudio.desktop"}
	if choice is "Uninstall everything" then
		set userParts to userParts & {"Application Support/com.pdfstudio.desktop", "WebKit/com.pdfstudio.desktop", "Logs/com.pdfstudio.desktop", "Preferences/com.pdfstudio.desktop.plist", "Saved Application State/com.pdfstudio.desktop.savedState"}
	end if
	repeat with part in userParts
		do shell script "/bin/rm -rf " & quoted form of (library & part)
	end repeat

	display dialog "PDF Studio was uninstalled." with title "Uninstall PDF Studio" buttons {"OK"} default button "OK" with icon note
end run
