-- Add a chart to a slide.
--
-- `add chart` is the only chart-creation command anywhere in iWork: Pages and
-- Numbers expose none, and the `chart` class has zero scriptable properties, so
-- a chart cannot be read or edited afterwards — only created and deleted.
--
-- Verified working in AppleScript (charts 0 -> 1); the JXA equivalent reports
-- success and creates nothing.
--
-- argv: 1 docId  2 slideIndex  3 rowNames(tab-separated)
--       4 columnNames(tab-separated)  5 data(rows newline-separated, cells tab-separated)
--       6 chartType  7 groupBy(row|column)

on run argv
	set docId to item 1 of argv
	set slideIndex to (item 2 of argv) as integer
	set rowNames to my splitText(item 3 of argv, tab)
	set colNames to my splitText(item 4 of argv, tab)
	set rawRows to my splitText(item 5 of argv, linefeed)
	set chartType to item 6 of argv
	set groupMode to item 7 of argv

	set dataRows to {}
	repeat with r in rawRows
		set cells to my splitText(r as text, tab)
		set rowValues to {}
		repeat with c in cells
			set end of rowValues to (c as text) as number
		end repeat
		set end of dataRows to rowValues
	end repeat

	tell application "Keynote"
		set theDoc to missing value
		repeat with d in documents
			try
				if ((id of d) as text) is docId then set theDoc to contents of d
			end try
		end repeat
		if theDoc is missing value then error "ETCH:STALE_DOC:no open document with id " & docId number -1728

		if slideIndex < 1 or slideIndex > (count of slides of theDoc) then error "ETCH:STALE_REF:slide " & slideIndex & " is out of range" number -1719

		set theSlide to slide slideIndex of theDoc
		set chartsBefore to count of charts of theSlide

		-- `add chart` is a legacy command that ignores the slide it is addressed
		-- to and draws on the document's CURRENT slide. Verified: charting
		-- "slide 5" while slide 4 was current put the chart on slide 4, silently
		-- and without error. So make the target current first.
		set current slide of theDoc to theSlide

		if groupMode is "column" then
			tell theSlide to add chart row names rowNames column names colNames data dataRows type my chartTypeFor(chartType) group by chart column
		else
			tell theSlide to add chart row names rowNames column names colNames data dataRows type my chartTypeFor(chartType) group by chart row
		end if

		-- Keynote builds the chart asynchronously; it is not in `charts` the
		-- instant the command returns. Poll briefly rather than guess a delay.
		set chartsAfter to chartsBefore
		repeat 20 times
			set chartsAfter to count of charts of theSlide
			if chartsAfter > chartsBefore then exit repeat
			delay 0.15
		end repeat
	end tell

	if chartsAfter is not (chartsBefore + 1) then error "ETCH:INTERNAL:the chart was not created" number -2700
	return "OK " & slideIndex & " " & chartsAfter
end run

on chartTypeFor(t)
	tell application "Keynote"
		if t is "pie_2d" then return pie_2d
		if t is "pie_3d" then return pie_3d
		if t is "vertical_bar_2d" then return vertical_bar_2d
		if t is "stacked_vertical_bar_2d" then return stacked_vertical_bar_2d
		if t is "horizontal_bar_2d" then return horizontal_bar_2d
		if t is "stacked_horizontal_bar_2d" then return stacked_horizontal_bar_2d
		if t is "vertical_bar_3d" then return vertical_bar_3d
		if t is "stacked_vertical_bar_3d" then return stacked_vertical_bar_3d
		if t is "horizontal_bar_3d" then return horizontal_bar_3d
		if t is "stacked_horizontal_bar_3d" then return stacked_horizontal_bar_3d
		if t is "area_2d" then return area_2d
		if t is "stacked_area_2d" then return stacked_area_2d
		if t is "area_3d" then return area_3d
		if t is "stacked_area_3d" then return stacked_area_3d
		if t is "line_2d" then return line_2d
		if t is "line_3d" then return line_3d
		if t is "scatterplot_2d" then return scatterplot_2d
	end tell
	error "ETCH:BAD_ARG:unknown chart type " & t number -1708
end chartTypeFor

on splitText(t, delim)
	set saved to AppleScript's text item delimiters
	set AppleScript's text item delimiters to delim
	set parts to text items of t
	set AppleScript's text item delimiters to saved
	return parts
end splitText
