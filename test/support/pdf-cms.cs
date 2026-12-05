// SPDX-License-Identifier: AGPL-3.0-or-later
// The signature half of the signed PDFs the tests make (signed-pdf.js). Built with the C# compiler that ships with Windows.
//   pdf-cms sign <dataFile> <cmsOut> <subject>     a detached CMS signature over the file
//   pdf-cms verify <dataFile> <cmsFile>            checks that signature over the data, not the chain: the signer signed itself
// The key is made for each signature, lives in memory only and reaches no certificate store.
using System;
using System.IO;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;

static class PdfCms
{
    static int Main(string[] args)
    {
        if (args.Length == 4 && args[0] == "sign") return Sign(args[1], args[2], args[3]);
        if (args.Length == 3 && args[0] == "verify") return Verify(args[1], args[2]);
        Console.Error.WriteLine("usage: pdf-cms sign <data> <cmsOut> <subject> | verify <data> <cms>");
        return 2;
    }

    static X509Certificate2 NewCertificate(string subject)
    {
        using (RSA rsa = RSA.Create(2048))
        {
            CertificateRequest request = new CertificateRequest(subject, rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.NonRepudiation, true));
            X509Certificate2 made = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddYears(1));
            // CmsSigner on .NET Framework reaches the key only through a certificate loaded from a PFX.
            byte[] pfx = made.Export(X509ContentType.Pfx, "x");
            return new X509Certificate2(pfx, "x", X509KeyStorageFlags.EphemeralKeySet | X509KeyStorageFlags.Exportable);
        }
    }

    static int Sign(string dataFile, string cmsOut, string subject)
    {
        SignedCms cms = new SignedCms(new ContentInfo(File.ReadAllBytes(dataFile)), true);
        CmsSigner signer = new CmsSigner(SubjectIdentifierType.IssuerAndSerialNumber, NewCertificate(subject));
        signer.DigestAlgorithm = new Oid("2.16.840.1.101.3.4.2.1");
        signer.IncludeOption = X509IncludeOption.EndCertOnly;
        signer.SignedAttributes.Add(new Pkcs9SigningTime());
        cms.ComputeSignature(signer, true);
        File.WriteAllBytes(cmsOut, cms.Encode());
        return 0;
    }

    static int Verify(string dataFile, string cmsFile)
    {
        SignedCms cms = new SignedCms(new ContentInfo(File.ReadAllBytes(dataFile)), true);
        try
        {
            cms.Decode(File.ReadAllBytes(cmsFile));
            cms.CheckSignature(true);
        }
        catch (CryptographicException e)
        {
            Console.WriteLine("FAIL " + e.Message.Trim());
            return 1;
        }
        Console.WriteLine("OK");
        return 0;
    }
}
