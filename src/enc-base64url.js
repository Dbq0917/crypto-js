(function () {
    // Shortcuts
    var C = CryptoJS;
    var C_lib = C.lib;
    var WordArray = C_lib.WordArray;
    var C_enc = C.enc;

    // Output characters are accumulated in fixed-size chunk arrays so a large
    // word array never needs one giant per-character array (and its large
    // join), keeping peak memory bounded regardless of input size.
    var CHUNK_SIZE = 4096;

    /**
     * Base64url encoding strategy.
     */
    var Base64url = C_enc.Base64url = {
        /**
         * Converts a word array to a Base64url string.
         *
         * @param {WordArray} wordArray The word array.
         *
         * @param {boolean} urlSafe Whether to use url safe
         *
         * @return {string} The Base64url string.
         *
         * @static
         *
         * @example
         *
         *     var base64String = CryptoJS.enc.Base64url.stringify(wordArray);
         */
        stringify: function (wordArray, urlSafe) {
            if (urlSafe === undefined) {
                urlSafe = true
            }
            // Shortcuts
            var words = wordArray.words;
            var sigBytes = wordArray.sigBytes;
            var map = urlSafe ? this._safe_map : this._map;

            // Clamp excess bits
            wordArray.clamp();

            // Convert
            var base64Chars = [];
            var chunks = null;
            for (var i = 0; i < sigBytes; i += 3) {
                var byte1 = (words[i >>> 2]       >>> (24 - (i % 4) * 8))       & 0xff;
                var byte2 = (words[(i + 1) >>> 2] >>> (24 - ((i + 1) % 4) * 8)) & 0xff;
                var byte3 = (words[(i + 2) >>> 2] >>> (24 - ((i + 2) % 4) * 8)) & 0xff;

                var triplet = (byte1 << 16) | (byte2 << 8) | byte3;

                for (var j = 0; (j < 4) && (i + j * 0.75 < sigBytes); j++) {
                    base64Chars.push(map[(triplet >>> (6 * (3 - j))) & 0x3f]);
                }

                if (base64Chars.length >= CHUNK_SIZE) {
                    if (!chunks) {
                        chunks = [];
                    }
                    chunks.push(base64Chars.join(''));
                    base64Chars = [];
                }
            }

            // Add padding
            var paddingChar = map.charAt(64);
            if (paddingChar) {
                while (base64Chars.length % 4) {
                    base64Chars.push(paddingChar);
                }
            }

            if (chunks) {
                chunks.push(base64Chars.join(''));

                return chunks.join('');
            }

            return base64Chars.join('');
        },

        /**
         * Converts a Base64url string to a word array.
         *
         * @param {string} base64Str The Base64url string.
         *
         * @param {boolean} urlSafe Whether to use url safe
         *
         * @return {WordArray} The word array.
         *
         * @static
         *
         * @example
         *
         *     var wordArray = CryptoJS.enc.Base64url.parse(base64String);
         */
        parse: function (base64Str, urlSafe) {
            if (urlSafe === undefined) {
                urlSafe = true
            }

            var map = urlSafe ? this._safe_map : this._map;
            var reverseMapKey = urlSafe ? '_safe_reverseMap' : '_reverseMap';
            var reverseMap = this[reverseMapKey];

            if (!reverseMap) {
                reverseMap = this[reverseMapKey] = buildReverseMap(map);
            }

            return parseLoop(base64Str, map, reverseMap);

        },

        _map: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=',
        _safe_map: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',
    };

    function buildReverseMap(map) {
        var reverseMap = [];
        for (var j = 0; j < 64; j++) {
            reverseMap[map.charCodeAt(j)] = j;
        }
        return reverseMap;
    }

    function parseLoop(base64Str, map, reverseMap) {
        var base64StrLength = base64Str.length;
        var paddingIndex = -1;

        // Padding is only legal as one or two trailing characters.
        var paddingChar = map.charAt(64);
        if (paddingChar) {
            paddingIndex = base64Str.indexOf(paddingChar);
            if (paddingIndex !== -1) {
                if (base64Str.lastIndexOf(paddingChar) !== base64StrLength - 1 ||
                        base64StrLength - paddingIndex > 2 ||
                        base64StrLength % 4 !== 0) {
                    throw new Error('Malformed Base64 data');
                }
                base64StrLength = paddingIndex;
            }
        }

        // A single leftover sextet cannot encode any byte and is undecodable.
        if (base64StrLength % 4 === 1) {
            throw new Error('Malformed Base64 data');
        }

        // Padding narrows the final quad; its unused trailing sextets must be
        // the padding characters themselves rather than alphabet characters.
        if (paddingIndex !== -1 && base64StrLength % 4 !== 0) {
            var validLength = (base64StrLength + 3) & ~3;
            for (var paddedIndex = base64StrLength; paddedIndex < validLength; paddedIndex++) {
                if (base64Str.charAt(paddedIndex) !== paddingChar) {
                    throw new Error('Malformed Base64 data');
                }
            }
        }


        // Convert quad by quad. Characters outside the alphabet are rejected
        // instead of silently decoding as zero, which would change the value.
        // Full quads take a branch-free fast path; only the final partial quad
        // needs boundary checks.
        var words = [];
        var byteIndex = 0;
        var fullQuads = base64StrLength >>> 2;
        var offset;
        for (var quad = 0; quad < fullQuads; quad++) {
            offset = quad << 2;
            var value0 = reverseMap[base64Str.charCodeAt(offset)];
            var value1 = reverseMap[base64Str.charCodeAt(offset + 1)];
            var value2 = reverseMap[base64Str.charCodeAt(offset + 2)];
            var value3 = reverseMap[base64Str.charCodeAt(offset + 3)];
            if (value0 === undefined || value1 === undefined ||
                    value2 === undefined || value3 === undefined) {
                throw new Error('Malformed Base64 data');
            }

            words[byteIndex >>> 2] |=
                    (((value0 << 2) | (value1 >>> 4)) & 0xff) << (24 - (byteIndex % 4) * 8);
            byteIndex++;
            words[byteIndex >>> 2] |=
                    (((value1 << 4) | (value2 >>> 2)) & 0xff) << (24 - (byteIndex % 4) * 8);
            byteIndex++;
            words[byteIndex >>> 2] |=
                    (((value2 << 6) | value3) & 0xff) << (24 - (byteIndex % 4) * 8);
            byteIndex++;
        }

        // Final partial quad (2 or 3 sextets -> 1 or 2 bytes).
        offset = fullQuads << 2;
        var remaining = base64StrLength - offset;
        if (remaining) {
            var tailValue0 = reverseMap[base64Str.charCodeAt(offset)];
            var tailValue1;
            var tailValue2;
            if (tailValue0 === undefined) {
                throw new Error('Malformed Base64 data');
            }
            if (remaining > 1) {
                tailValue1 = reverseMap[base64Str.charCodeAt(offset + 1)];
                if (tailValue1 === undefined) {
                    throw new Error('Malformed Base64 data');
                }
                words[byteIndex >>> 2] |=
                    (((tailValue0 << 2) | (tailValue1 >>> 4)) & 0xff) << (24 - (byteIndex % 4) * 8);
                byteIndex++;
            }

            if (remaining > 2) {
                tailValue2 = reverseMap[base64Str.charCodeAt(offset + 2)];
                if (tailValue2 === undefined) {
                    throw new Error('Malformed Base64 data');
                }
                words[byteIndex >>> 2] |=
                    (((tailValue1 << 4) | (tailValue2 >>> 2)) & 0xff) << (24 - (byteIndex % 4) * 8);
                byteIndex++;
            }
        }

        return WordArray.create(words, byteIndex);
    }
}());
