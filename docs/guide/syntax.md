# Search syntax

This page describes what a user types into a search input. The examples use a list of journeys with the columns
*Line* (text), *Walking time* (duration), *Transfers* (number), *Arrival* (date and time) and *Status* (one of
*On time*, *Late*, *Cancelled*). The [help](./translations.md#help) the library generates for a field list contains
the same rules in the user's language.

## Words

Words separated by spaces must all be found in a row, each in any column. Upper and lower case letters are the same,
and so are letters with and without diacritics (`kovac` finds *Kovač*), unless the field keeps diacritics significant
([`foldDiacritics: false`](./fields.md#options)).

| Text | Finds |
| --- | --- |
| `bus` | rows with “bus” in any searchable column |
| `bus night` | rows with “bus” and “night”, each in any column |
| `"night bus"` | rows with the phrase “night bus” |

Text in double quotes is one word and may contain spaces and the characters that otherwise have a meaning (`:`, `;`,
`!`, `>`, `..`). The typographic pairs `„…“`, `“…”`, `»…«` and `«…»` quote in the same way; a quote is closed only
by its own closing character. A word may mix quoted and unquoted parts: `line:"N 1"`.

## Columns

A column name and a colon limit a word to that column: `line:N1`. Part of the name is enough, and every column whose
name contains it is searched, so `time:` searches *Walking time* and any other column with “time” in its name. Field
definitions may add further names (aliases), such as `walk` for *Walking time*.

A column name in double quotes must match the whole name and may contain spaces: `"Walking time":<30min`.

The column name applies only to the word it starts. To search one column for several words, repeat it:
`line:night line:bus`. A word whose part before the colon names no column is searched as it is: `12:30` is a value,
not the column “12”, and `foo:bar` is the text “foo:bar”.

A field definition may exclude a column from words without a column name; such a column is searched only through its
name.

## Alternatives

A semicolon separates alternatives; a word matches when any of them is found: `line:N1;N2`, `status:late;cancelled`.

## Comparisons and ranges

| Text | Finds |
| --- | --- |
| `transfers:<=1` | at most one transfer |
| `walk:<30min` | walking time under 30 minutes |
| `arrival:>=2026` | arrivals from 1 January 2026 |
| `transfers:1..3` | one to three transfers, both ends included |
| `transfers:2..` | two or more |
| `walk:..10min` | up to ten minutes |
| `line:=N1` | only the line named exactly “N1” |

`>`, `>=`, `<` and `<=` compare numbers, dates, times, durations and text in alphabetical order; dates and times
may also count from now (`arrival:<+30min`, see [Values](#values)). `=` finds only the
exact value instead of text that contains it. Two dots give a range that includes both ends.

Dates and times stand for their whole period: `2026` is the whole year, `9:00` the whole minute. So `arrival:<2026`
finds arrivals before 2026, `arrival:<=2026` arrivals up to the end of 2026, and `arrival:Q1.2026..Q2.2026` the first
half of 2026.

## Negation

`!` before a word finds the rows that do not match it: `!status:late`, `!bus`. Only a whole word is negated.

## Empty values

`=""` finds rows where a column has no value: `line:=""`. With `!` it finds rows that have one: `!line:=""`.

## Regular expressions

A value between slashes is a regular expression: `line:/^N[0-9]$/` finds the lines N0 to N9. It finds a match
anywhere in the text, upper and lower case letters are the same. A semicolon inside a regular expression separates
alternatives unless it is in double quotes: `/"a;b"/`.

The supported features are those common to JavaScript, Python and PostgreSQL: literals, `.`, `^`, `$`, `|`, groups
`(…)` and `(?:…)`, classes `[…]` and `[^…]`, `\d`, `\w`, `\s`, `\b` and their negations, and the quantifiers `*`, `+`,
`?`, `{m}`, `{m,}`, `{m,n}` (each optionally followed by `?`). Nested repetition such as `(a+)+` is refused, and so
is a pattern whose repetitions add up to more than 1000 characters (`a{1000}b`, `(a{100}){11}`).

## Values

How a value is written depends on the column's kind and on the user's language.

**Numbers**: digits, an optional minus sign and the decimal separator of the language, without thousands separators:
`12`, `-3`, `12.5` in English, `12,5` in Slovenian.

**Dates**:

| Form | English (UK) | Slovenian | Means |
| --- | --- | --- | --- |
| year | `2026` | `2026` | the whole year |
| quarter | `Q1.2026` | `Q1.2026` | January to March |
| ISO week | `W32.2026` | `W32.2026` | Monday to Sunday of ISO week 32 |
| ISO month | `2026-08` | `2026-08` | August 2026 |
| ISO day | `2026-10-21` | `2026-10-21` | 21 October 2026 |
| day | `21/10/2026` | `21.10.2026` | 21 October 2026 |
| month | `8/2026` | `8.2026` | August 2026 |

Day and month follow the date order of the language (`10/21/2026` in US English); the separator may be a dot, a slash
or a hyphen. Years have four digits.

**Times of day**: `9:00`, `14:30`, `14:30:15`, or with `am`/`pm` in every language: `9am`, `2:30pm` (`12am` is
midnight, `12pm` noon). A time is its minute, or its second when it has seconds: `<=9:00` also finds 9:00:59.

**Relative to now**: a date, date-time or time of day may be written as `+` or `-` followed by a duration (the forms
below, without a number on its own). It counts from the moment the filter runs, not from when it was typed, so a
saved filter stays current:

| Text | Finds |
| --- | --- |
| `arrival:<+30min` | arrivals before the moment 30 minutes from now |
| `arrival:-10min..+1h` | arrivals from 10 minutes ago to an hour from now |
| `arrival:>=-7d` | arrivals in the last 7 days |
| `day:-1d` | yesterday (in a date column, the offset names the whole day) |
| `day:>-7d` | days after the day 7 days ago |

In a date-time column the offset names a moment to the millisecond. In a date column it moves the wall clock of the
record's time zone, where a day always has 24 hours, and names the day the clock then shows: `-1d` is yesterday and
`-7d` the same weekday a week back, also across a change to or from summer time. In a column of times of day it names
the time of day of the moment: such a comparison does not cross midnight, so `-10min..+1h` at 23:50 finds nothing. A
column with both dates and times of day reads the offset as a moment only. In a number or duration column `-` is the
sign of the value and `+` is not a number or duration.

**Durations**:

| Form | Examples |
| --- | --- |
| units `d`, `h`, `min`, `s`, largest first | `90min`, `1h30min`, `2d`, `1h30min15s` |
| hours and minutes | `1h30` |
| one unit with a decimal fraction | `1.5h` (`1,5h` in Slovenian) |
| clock | `1:30`, `0:45:30` |
| a number without a unit | `30`, in the column's own unit where it has one |

A `-` before any form makes the duration negative: a negative delay is an early arrival. `delay:<-2min` finds
arrivals more than 2 minutes early, `delay:-5min..5min` those within 5 minutes either way; `-1h30min`, `-1:30` and,
in a column with a unit, `-5` are negative too.

Minutes are `min`: `m` is not a unit, so `30m` is not a duration. A duration has no spaces: `1h 30min` is two words,
`1h` and `30min`, each searched on its own; write `1h30min`. The decimal fraction uses the decimal separator of the
language, as numbers do: `1.5h` in English is not a duration in Slovenian.

**Choices**: columns with a fixed set of values are searched by the names the user sees. `status:late` finds every
row whose status name contains “late”, `status:=Late` only the status named *Late*. Comparisons, ranges and regular
expressions apply to the names in the same way.

A column may accept several kinds of values: an *Arrival* column with dates and times takes both `arrival:21/10/2026`
and `arrival:<9:00`.

## Errors

A text that cannot be read gives one error, for the first problem in the text, with the position of the character
where it is:

| Text | Error |
| --- | --- |
| `"night bus` | the quote is not closed |
| `transfers:` | the colon is not followed by a value |
| `!` | the exclamation mark is not followed by a search term |
| `transfers:>` | the comparison has no value |
| `transfers:..` | the range has neither a start nor an end |
| `walk:soon` | “soon” is not a valid value for *Walking time* |
| `transfers:/1/` | *Transfers* cannot be searched with a regular expression |
| `line:/a(/` | the regular expression is not valid |

A word without a column name never gives a value error: it finds nothing in the columns whose values it is not.
