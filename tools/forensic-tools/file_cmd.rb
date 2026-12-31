# SPDX-License-Identifier: AGPL-3.0-or-later
# Takes the place of zsteg's file_cmd.rb, which starts the program `file`: names what begins like a file.
module ZSteg
  class FileCmd
    KINDS = {
      "\x89PNG\r\n\x1a\n" => 'png', "\xff\xd8\xff" => 'jpg', 'GIF87a' => 'gif', 'GIF89a' => 'gif', "PK\x03\x04" => 'zip', "7z\xbc\xaf\x27\x1c" => '7z',
      "Rar!\x1a\x07" => 'rar', '%PDF-' => 'pdf', "\x1f\x8b\x08" => 'gzip', 'BZh' => 'bzip2', "\xfd7zXZ\x00" => 'xz', "\x7fELF" => 'program', 'OggS' => 'ogg',
      'fLaC' => 'flac', 'ID3' => 'mp3', "SQLite format 3\x00" => 'sqlite',
    }.transform_keys(&:b)
    Result = Struct.new(:title)

    def start! = nil
    def stop! = nil

    def data2result(data)
      kind = KINDS.find { |start, _| data.b.start_with?(start) }
      kind && Result.new(kind[1])
    end
  end
end
