-- Move, duplicate or delete a slide.
--
-- AppleScript because the JXA `move` is actively destructive: on a four-slide
-- deck, K.move(doc.slides[3], {to: doc.slides.at(0)}) produced a THREE-slide
-- deck — it replaced the target instead of reordering. AppleScript's
-- `move slide N to before slide M` preserves the count.
--
-- Indices arrive already verified and healed by resolve-slide.jxa.js, under the
-- same app lock.
--
-- argv: 1 docId  2 action(move|duplicate|delete)  3 slideIndex
--       4 placement(before|after|beginning|end|"")  5 anchorIndex

on run argv
	set docId to item 1 of argv
	set theAction to item 2 of argv
	set slideIndex to (item 3 of argv) as integer
	set placement to item 4 of argv
	set anchorIndex to (item 5 of argv) as integer

	tell application "Keynote"
		set theDoc to missing value
		repeat with d in documents
			try
				if ((id of d) as text) is docId then set theDoc to contents of d
			end try
		end repeat
		if theDoc is missing value then error "ETCH:STALE_DOC:no open document with id " & docId number -1728

		set beforeCount to count of slides of theDoc
		if slideIndex < 1 or slideIndex > beforeCount then error "ETCH:STALE_REF:slide " & slideIndex & " is out of range" number -1719

		if theAction is "delete" then
			if beforeCount is 1 then error "ETCH:UNSUPPORTED:a presentation must keep at least one slide" number -1708
			delete slide slideIndex of theDoc
			set resultIndex to 0

		else if theAction is "duplicate" then
			duplicate slide slideIndex of theDoc
			-- Keynote places the copy immediately after the original.
			set resultIndex to slideIndex + 1

		else
			if anchorIndex < 1 or anchorIndex > beforeCount then error "ETCH:STALE_REF:anchor slide " & anchorIndex & " is out of range" number -1719
			if slideIndex is anchorIndex then error "ETCH:BAD_ARG:a slide cannot be moved relative to itself" number -1708

			if placement is "beginning" then
				move slide slideIndex of theDoc to before slide 1 of theDoc
				set resultIndex to 1
			else if placement is "end" then
				move slide slideIndex of theDoc to after slide beforeCount of theDoc
				set resultIndex to beforeCount
			else if placement is "before" then
				move slide slideIndex of theDoc to before slide anchorIndex of theDoc
				if slideIndex < anchorIndex then
					set resultIndex to anchorIndex - 1
				else
					set resultIndex to anchorIndex
				end if
			else
				move slide slideIndex of theDoc to after slide anchorIndex of theDoc
				if slideIndex < anchorIndex then
					set resultIndex to anchorIndex
				else
					set resultIndex to anchorIndex + 1
				end if
			end if
		end if

		set afterCount to count of slides of theDoc
	end tell

	-- A move or duplicate that changed the count unexpectedly means the app did
	-- something other than what we asked. Surface it rather than report success.
	if theAction is "delete" then
		if afterCount is not (beforeCount - 1) then error "ETCH:INTERNAL:delete changed the slide count from " & beforeCount & " to " & afterCount number -2700
	else if theAction is "duplicate" then
		if afterCount is not (beforeCount + 1) then error "ETCH:INTERNAL:duplicate changed the slide count from " & beforeCount & " to " & afterCount number -2700
	else
		if afterCount is not beforeCount then error "ETCH:INTERNAL:move changed the slide count from " & beforeCount & " to " & afterCount number -2700
	end if

	return "OK " & resultIndex & " " & beforeCount & " " & afterCount
end run
