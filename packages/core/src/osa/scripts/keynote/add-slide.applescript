-- Insert a slide at a specific position.
--
-- AppleScript, not JXA, because every JXA positional form fails on iWork 14.4:
-- `doc.slides.beginning`, `doc.slides.end` and `doc.slides.at(n)` all raise
-- "Forme de clé invalide" (-10002), and K.make({new:'slide', at: …}) raises a
-- coercion error. AppleScript's `make new slide at after slide N of theDoc`
-- works, as do `at beginning of slides` and `at end of slides`.
--
-- The anchor index has already been verified and healed by resolve-slide.jxa.js
-- under the same app lock.
--
-- argv: 1 docId  2 placement(beginning|end|before|after)  3 anchorIndex
--       4 layoutName ("" = theme default)  5 flags (any of "t","b","n" for the
--       fields the caller actually wants set — an empty string is a legitimate
--       value to write, so presence has to be signalled separately)
--       6 title  7 body  8 notes

on run argv
	set docId to item 1 of argv
	set placement to item 2 of argv
	set anchorIndex to (item 3 of argv) as integer
	set layoutName to item 4 of argv
	set setFlags to item 5 of argv
	set theTitle to item 6 of argv
	set theBody to item 7 of argv
	set theNotes to item 8 of argv

	set wantsTitle to (setFlags contains "t")
	set wantsBody to (setFlags contains "b")
	set wantsNotes to (setFlags contains "n")

	tell application "Keynote"
		set theDoc to missing value
		repeat with d in documents
			try
				if ((id of d) as text) is docId then set theDoc to contents of d
			end try
		end repeat
		if theDoc is missing value then error "ETCH:STALE_DOC:no open document with id " & docId number -1728

		set beforeCount to count of slides of theDoc

		-- Resolve the layout by exact name, then case-insensitively.
		set theLayout to missing value
		if layoutName is not "" then
			repeat with L in slide layouts of theDoc
				if (name of L) as text is layoutName then set theLayout to contents of L
			end repeat
			if theLayout is missing value then
				repeat with L in slide layouts of theDoc
					if my lower((name of L) as text) is my lower(layoutName) then set theLayout to contents of L
				end repeat
			end if
			if theLayout is missing value then
				error "ETCH:BAD_ARG:no slide layout named " & layoutName & " in this theme" number -1728
			end if
		end if

		-- Insert.
		if placement is "beginning" then
			if theLayout is missing value then
				set newSlide to make new slide at beginning of slides of theDoc
			else
				set newSlide to make new slide at beginning of slides of theDoc with properties {base layout:theLayout}
			end if
			set newIndex to 1
		else if placement is "end" then
			if theLayout is missing value then
				set newSlide to make new slide at end of slides of theDoc
			else
				set newSlide to make new slide at end of slides of theDoc with properties {base layout:theLayout}
			end if
			set newIndex to (count of slides of theDoc)
		else if placement is "before" then
			if anchorIndex < 1 or anchorIndex > beforeCount then error "ETCH:STALE_REF:anchor slide " & anchorIndex & " is out of range" number -1719
			if theLayout is missing value then
				set newSlide to make new slide at before slide anchorIndex of theDoc
			else
				set newSlide to make new slide at before slide anchorIndex of theDoc with properties {base layout:theLayout}
			end if
			set newIndex to anchorIndex
		else
			if anchorIndex < 1 or anchorIndex > beforeCount then error "ETCH:STALE_REF:anchor slide " & anchorIndex & " is out of range" number -1719
			if theLayout is missing value then
				set newSlide to make new slide at after slide anchorIndex of theDoc
			else
				set newSlide to make new slide at after slide anchorIndex of theDoc with properties {base layout:theLayout}
			end if
			set newIndex to anchorIndex + 1
		end if

		-- Fill the placeholders the caller asked for.
		tell slide newIndex of theDoc
			if wantsTitle then
				set title showing to true
				set object text of default title item to theTitle
			end if
			if wantsBody then
				set body showing to true
				set object text of default body item to theBody
			end if
			if wantsNotes then set presenter notes to theNotes
		end tell

		set afterCount to count of slides of theDoc
		set finalLayout to (name of base layout of slide newIndex of theDoc) as text
	end tell

	return "OK " & newIndex & " " & beforeCount & " " & afterCount & " " & finalLayout
end run

on lower(t)
	set upperChars to "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	set lowerChars to "abcdefghijklmnopqrstuvwxyz"
	set out to ""
	repeat with c in characters of t
		set cc to c as text
		set o to offset of cc in upperChars
		if o > 0 then
			set out to out & character o of lowerChars
		else
			set out to out & cc
		end if
	end repeat
	return out
end lower
