# SPDX-License-Identifier: AGPL-3.0-or-later
# Runs zsteg inside Pomelo's box: prints a line for each find with where, what, from which byte, its name or size, and in base64 its text and the first bytes there.
# In the middle of a check, this Ruby can stop with "unreachable" while it cleans its memory.
GC.disable
$:.unshift "#{__dir__}/lib"
Warning[:deprecated] = false
# A worker's stack is too small for files that load each other, so each is loaded by itself.
%w[zlib stringio rainbow rainbow/ext/string zpng/string_ext zpng/deep_copyable zpng/color zpng/block set zpng/scan_line zpng/scan_line/mixins zpng/chunk
   zpng/text_chunk zpng/adam7_decoder zpng/hexdump zpng/metadata zpng/pixels iostruct zpng/bmp/reader zpng/jpeg/chunks zpng/jpeg/reader zpng/image zpng
   zsteg/extractor/byte_extractor zsteg/extractor/color_extractor singleton forwardable/impl forwardable prime zsteg/extractor zsteg/checker/scanline_checker
   zsteg/checker/steganography_png zsteg/checker/wbstego zsteg/checker/zlib zsteg/checker zsteg/result zsteg/file_cmd zsteg].each do |name|
  require name
rescue NameError
  next
end
require 'zsteg'

class ZSteg::Checker
  def print(*) = nil
  def puts(*) = nil
  def printf(*) = nil

  def process_result(data, params)
    return if @cache[data]
    @cache[data] = true
    row = case found = data2result(data, params)
          when ZSteg::Result::Text then ['text', found.offset, '', found.text]
          when ZSteg::Result::OpenStego then ['openstego', 0, '', found.fname.to_s]
          when ZSteg::FileCmd::Result then ['file', 0, found.title, '']
          when Zlib::Result then ['zlib', found.offset, found.data.size, found.data.byteslice(0, 256)]
          end
    $stdout.puts [params[:title], *row[0..2], [row[3]].pack('m0'), [data.byteslice(0, 16)].pack('m0')].join("\t") if row
  end

  plain = instance_method(:check_channels)
  define_method(:check_channels) do |*args|
    plain.bind_call(self, *args).tap { GC.enable; GC.start; GC.disable }
  end
end

# zpng unpacks a row by asking for the one above it, which fills the stack after about 300 rows.
class ZPNG::ScanLine
  plain = instance_method(:decoded_bytes)
  define_method(:decoded_bytes) do
    next @decoded_bytes if @decoded_bytes
    rows = @image.scanlines
    first = @idx
    first -= 1 while first > 0 && rows[first].filter.to_i > FILTER_SUB && !rows[first - 1].instance_variable_get(:@decoded_bytes)
    (first...@idx).each { |i| plain.bind_call(rows[i]) }
    plain.bind_call(self)
  end
end

ZSteg::Checker.new(ZPNG::Image.load(ARGV[0]), extra_checks: false).check
