// Puts a round badge with one of macOS's SF Symbols in the corner of an icon, so that
// Trackmania 2020 Diagnostics looks like the game's app, but not the same.
//
//   osascript -l JavaScript badge-icon.js <icon.png> <badged.png> [symbol]
//
// The picture is 512 pixels square, which sips scales down for the app's icon sizes.
ObjC.import('AppKit')

const SIZE = 512
// A page under a magnifying glass, for the report the app writes.
const SYMBOL = 'doc.text.magnifyingglass'

function run(argv) {
  const base = $.NSImage.alloc.initWithContentsOfFile(argv[0])
  if (base.isNil()) throw new Error('Cannot read ' + argv[0])
  const symbol = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription(argv[2] || SYMBOL, 'Diagnostics')
  if (symbol.isNil()) throw new Error('No symbol ' + (argv[2] || SYMBOL))

  const picture = $.NSBitmapImageRep.alloc
    .initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
      null, SIZE, SIZE, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0)
  $.NSGraphicsContext.saveGraphicsState
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(picture))
  base.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, SIZE, SIZE), $.NSMakeRect(0, 0, 0, 0),
    $.NSCompositingOperationCopy, 1)

  // A white ring around a dark disc stands out on the green tile and on the white logo alike.
  const diameter = SIZE * 0.46
  const margin = SIZE * 0.03
  const x = SIZE - diameter - margin
  const y = margin
  $.NSColor.whiteColor.setFill
  $.NSBezierPath.bezierPathWithOvalInRect($.NSMakeRect(x, y, diameter, diameter)).fill
  const ring = diameter * 0.06
  $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.11, 0.11, 0.12, 1).setFill
  $.NSBezierPath.bezierPathWithOvalInRect($.NSMakeRect(x + ring, y + ring, diameter - 2 * ring, diameter - 2 * ring)).fill

  const style = $.NSImageSymbolConfiguration.configurationWithPointSizeWeight(diameter * 0.5, 0.3)
    .configurationByApplyingConfiguration($.NSImageSymbolConfiguration.configurationWithHierarchicalColor($.NSColor.whiteColor))
  const glyph = symbol.imageWithSymbolConfiguration(style)
  const width = glyph.size.width
  const height = glyph.size.height
  glyph.drawInRectFromRectOperationFraction($.NSMakeRect(x + (diameter - width) / 2, y + (diameter - height) / 2, width, height),
    $.NSMakeRect(0, 0, 0, 0), $.NSCompositingOperationSourceOver, 1)
  $.NSGraphicsContext.restoreGraphicsState

  const png = picture.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary)
  if (png.isNil() || !png.writeToFileAtomically(argv[1], true)) throw new Error('Cannot write ' + argv[1])
}
