-- Export a document to PDF / Office / EPUB / CSV / movie / images.
--
-- AppleScript rather than JXA for one reason: `with timeout of N seconds`.
-- JXA cannot raise the 120-second Apple Event ceiling (Application.timeout
-- throws), so a Keynote movie export would report -1712 while the app quietly
-- finished the job in the background — the worst possible outcome, because a
-- retry then exports twice.
--
-- Its output is a path and a status, so AppleScript's lack of JSON never bites.
--
-- argv: 1 appName  2 docId  3 posixPath  4 format  5 timeoutSeconds
--       6 optionsJSON-ish k=v;k=v list (parsed below; values are enum names,
--         booleans or text supplied by an already-validated Zod schema)

on run argv
	set appName to item 1 of argv
	set docId to item 2 of argv
	set outPath to item 3 of argv
	set fmt to item 4 of argv
	set timeoutSeconds to (item 5 of argv) as integer
	set optionSpec to item 6 of argv

	set opts to parseOptions(optionSpec)

	if appName is "Keynote" then
		tell application "Keynote"
			set theDoc to missing value
			repeat with d in documents
				try
					if ((id of d) as text) is docId then set theDoc to contents of d
				end try
			end repeat
			if theDoc is missing value then error "ETCH:STALE_DOC:no open document with id " & docId number -1728
			with timeout of timeoutSeconds seconds
				if fmt is "PDF" then
					export theDoc to POSIX file outPath as PDF with properties (my kPdfProps(opts))
				else if fmt is "Microsoft PowerPoint" then
					export theDoc to POSIX file outPath as Microsoft PowerPoint
				else if fmt is "QuickTime movie" then
					export theDoc to POSIX file outPath as QuickTime movie with properties (my kMovieProps(opts))
				else if fmt is "slide images" then
					export theDoc to POSIX file outPath as slide images with properties (my kImageProps(opts))
				else if fmt is "HTML" then
					export theDoc to POSIX file outPath as HTML
				else if fmt is "Keynote 09" then
					export theDoc to POSIX file outPath as Keynote 09
				else
					error "ETCH:BAD_ARG:unsupported Keynote export format " & fmt number -1708
				end if
			end timeout
		end tell

	else if appName is "Pages" then
		tell application "Pages"
			set theDoc to missing value
			repeat with d in documents
				try
					if ((id of d) as text) is docId then set theDoc to contents of d
				end try
			end repeat
			if theDoc is missing value then error "ETCH:STALE_DOC:no open document with id " & docId number -1728
			with timeout of timeoutSeconds seconds
				if fmt is "PDF" then
					export theDoc to POSIX file outPath as PDF with properties (my pPdfProps(opts))
				else if fmt is "Microsoft Word" then
					export theDoc to POSIX file outPath as Microsoft Word
				else if fmt is "EPUB" then
					export theDoc to POSIX file outPath as EPUB
				else if fmt is "unformatted text" then
					export theDoc to POSIX file outPath as unformatted text
				else if fmt is "formatted text" then
					export theDoc to POSIX file outPath as formatted text
				else if fmt is "Pages 09" then
					export theDoc to POSIX file outPath as Pages 09
				else
					error "ETCH:BAD_ARG:unsupported Pages export format " & fmt number -1708
				end if
			end timeout
		end tell

	else if appName is "Numbers" then
		tell application "Numbers"
			set theDoc to missing value
			repeat with d in documents
				try
					if ((id of d) as text) is docId then set theDoc to contents of d
				end try
			end repeat
			if theDoc is missing value then error "ETCH:STALE_DOC:no open document with id " & docId number -1728
			with timeout of timeoutSeconds seconds
				if fmt is "PDF" then
					export theDoc to POSIX file outPath as PDF with properties (my nPdfProps(opts))
				else if fmt is "Microsoft Excel" then
					export theDoc to POSIX file outPath as Microsoft Excel
				else if fmt is "CSV" then
					export theDoc to POSIX file outPath as CSV
				else if fmt is "Numbers 09" then
					export theDoc to POSIX file outPath as Numbers 09
				else
					error "ETCH:BAD_ARG:unsupported Numbers export format " & fmt number -1708
				end if
			end timeout
		end tell

	else
		error "ETCH:BAD_ARG:unknown app " & appName number -1708
	end if

	return "OK " & outPath
end run

-- Parse "key=value;key=value" into a list of {key, value} pairs.
on parseOptions(spec)
	set out to {}
	if spec is "" then return out
	set AppleScript's text item delimiters to ";"
	set parts to text items of spec
	set AppleScript's text item delimiters to ""
	repeat with p in parts
		set pp to p as text
		if pp is not "" then
			set eq to offset of "=" in pp
			if eq > 1 then
				set end of out to {text 1 thru (eq - 1) of pp, text (eq + 1) thru -1 of pp}
			end if
		end if
	end repeat
	return out
end parseOptions

on optValue(opts, k, fallback)
	repeat with pair in opts
		if (item 1 of pair) is k then return item 2 of pair
	end repeat
	return fallback
end optValue

on optBool(opts, k, fallback)
	set v to optValue(opts, k, missing value)
	if v is missing value then return fallback
	return v is "true"
end optBool

-- Keynote PDF: export style, image quality, and the four content toggles.
on kPdfProps(opts)
	set qualityName to my optValue(opts, "imageQuality", "Best")
	set styleName to my optValue(opts, "exportStyle", "IndividualSlides")
	tell application "Keynote"
		if styleName is "SlideWithNotes" then
			set styleValue to SlideWithNotes
		else if styleName is "Handouts" then
			set styleValue to Handouts
		else
			set styleValue to IndividualSlides
		end if
		if qualityName is "Good" then
			set qualityValue to Good
		else if qualityName is "Better" then
			set qualityValue to Better
		else
			set qualityValue to Best
		end if
		return {export style:styleValue, PDF image quality:qualityValue, skipped slides:my optBool(opts, "skippedSlides", false), all stages:my optBool(opts, "allStages", false), borders:my optBool(opts, "borders", false), slide numbers:my optBool(opts, "slideNumbers", false)}
	end tell
end kPdfProps

on kMovieProps(opts)
	tell application "Keynote"
		set fmtName to my optValue(opts, "movieFormat", "format1080p")
		if fmtName is "format360p" then
			set formatValue to format360p
		else if fmtName is "format540p" then
			set formatValue to format540p
		else if fmtName is "format720p" then
			set formatValue to format720p
		else if fmtName is "format2160p" then
			set formatValue to format2160p
		else if fmtName is "native size" then
			set formatValue to native size
		else
			set formatValue to format1080p
		end if
		return {movie format:formatValue, all stages:my optBool(opts, "allStages", true), skipped slides:my optBool(opts, "skippedSlides", false)}
	end tell
end kMovieProps

on kImageProps(opts)
	tell application "Keynote"
		set fmtName to my optValue(opts, "imageFormat", "PNG")
		if fmtName is "JPEG" then
			set formatValue to JPEG
		else if fmtName is "TIFF" then
			set formatValue to TIFF
		else
			set formatValue to PNG
		end if
		return {image format:formatValue, skipped slides:my optBool(opts, "skippedSlides", false)}
	end tell
end kImageProps

on pPdfProps(opts)
	tell application "Pages"
		set qualityName to my optValue(opts, "imageQuality", "Best")
		if qualityName is "Good" then
			set qualityValue to Good
		else if qualityName is "Better" then
			set qualityValue to Better
		else
			set qualityValue to Best
		end if
		return {image quality:qualityValue, include comments:my optBool(opts, "includeComments", false), include annotations:my optBool(opts, "includeAnnotations", false)}
	end tell
end pPdfProps

on nPdfProps(opts)
	tell application "Numbers"
		set qualityName to my optValue(opts, "imageQuality", "Best")
		if qualityName is "Good" then
			set qualityValue to Good
		else if qualityName is "Better" then
			set qualityValue to Better
		else
			set qualityValue to Best
		end if
		return {image quality:qualityValue, include comments:my optBool(opts, "includeComments", false)}
	end tell
end nPdfProps
