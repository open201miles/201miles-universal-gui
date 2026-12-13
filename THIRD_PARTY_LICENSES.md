# Third-party licenses

This file lists material in `ellmos-system-gui` that comes from other projects, with the license notices their licenses
require. The project's own license is in `LICENSE`.

## Icons

All line icons of the interface come from one set, **Tabler Icons** (below). The paths are used unchanged, with the
stroke width set in `src/lib/icons.mjs`. Feather and Lucide icons, and the icons an earlier version generated with agy,
were replaced by Tabler icons in Stage 2 (2026-12-13), so their license notices are no longer needed here.

One drawing is not from a library: the microphone of the voice controls (`src/lib/ui-icons.mjs`), the variant B the user
approved on 2026-12-03 (ticket T-20261121-379890712). It is an own drawing of a plain capsule and holder; no matching icon
was looked for or found in another set.

### Tabler Icons (MIT)

Source: `@tabler/icons` 3.58.0, https://github.com/tabler/tabler-icons

UI icons (src/lib/icons.mjs, src/components/Icon.astro, 116 icons): activity, adjustments-horizontal, alarm, alert-circle, alert-triangle, archive, arrow-back-up, arrow-right, arrow-up-right, arrows-left-right, arrows-shuffle, bell, bell-off, bolt, book, books, brain, broadcast, building-bank, bulb, calendar, calendar-event, camera, candle, chart-bar, check, checklist, chevron-left, chevron-right, circle-check, circle-dashed, clipboard, clipboard-check, clock, cloud, coins, compass, cpu, crane, crown, database, device-desktop, device-floppy, device-mobile, dna, dots, droplet, ear, external-link, eye, file, file-certificate, file-text, fish-hook, flame, gavel, heart, help-circle, home, inbox, key, leaf, link, lock, mail, message, message-circle, mood-smile, moon, mountain, movie, notebook, notes, package, palette, pencil, pin, pinned-off, player-pause, player-play, player-stop, plug, plug-connected, plus, power, printer, puzzle, radio, refresh, ripple, robot, rocket, ruler-2, salt, scale, search, send, server, settings, shield, spy, star, stethoscope, sun, target, ticket, tool, train, trash, trident, user, users, volume, world, x, yin-yang.

```
MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Fonts

### IBM Plex Sans & IBM Plex Mono (SIL OFL 1.1)

Sources: `@fontsource/ibm-plex-sans` 5.3.1 and `@fontsource/ibm-plex-mono` 5.3.2, https://github.com/IBM/plex

Bundled locally into the static build (no runtime CDN requests).

```
IBM Plex Sans (@fontsource/ibm-plex-sans): Copyright 2019 IBM Corp. All rights reserved.
IBM Plex Mono (@fontsource/ibm-plex-mono): Copyright 2017 IBM Corp. All rights reserved.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
