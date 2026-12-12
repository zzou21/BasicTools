'''
Python for pdf merger

Main frame borrowed from https://artifex.com/blog/how-to-merge-pdfs-with-pymupdf-a-complete-guide
'''

import pymupdf

def pdfMerger(individualPdfList, outputDirectory):
    mergedPdf = pymupdf.open()

    #to double check
    successCounter = 0
    for onePDF in individualPdfList:
        onePDFDoc = pymupdf.open(onePDF)
        try:
            mergedPdf.insert_pdf(onePDFDoc)
            successCounter += 1
        except Exception as e:
            print("Ran into an error: ", e)
        onePDFDoc.close()

    mergedPdf.save(outputDirectory)
    mergedPdf.close()
    print(f"Merged {successCounter} out of {len(individualPdfList)} PDFs")
    

if __name__ == "__main__":
    individualPdfList = [
        "one.pdf",
        "two.pdf",
    ]
    #that was an example

    outputDirectory = "~/Desktop"
    pdfMerger(individualPdfList, outputDirectory)