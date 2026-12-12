'''
Python for image converesion

This version currently only works when the "inputImageDirectory" only stores images that I want to convert. I would create a directory and put all the images that I want to change in there.
'''

from PIL import Image
import pillow_heif
import os

pillow_heif.register_heif_opener()

def imageConverter(inputImageDirectory, outputDirectory, targetImageFileFormat):

    for oneImage in os.listdir(inputImageDirectory):
        inputPath = os.path.join(inputImageDirectory, oneImage)
        fileBaseName = os.path.splitext(oneImage)[0]
        fileExtension = os.path.splitext(oneImage)[1].lower()
        newImagePath = os.path.join(outputDirectory, fileBaseName + targetImageFileFormat)

        #for heic or heif images
        if fileExtension == ".heic" or fileExtension == ".heif":

            with Image.open(inputPath) as heiImage:
                savingArguments = {}
                exifInfo = heiImage.info.get("exif")
                if exifInfo:
                    savingArguments["exif"] = exifInfo

                if targetImageFileFormat == ".jpg" or targetImageFileFormat == ".jpeg" or targetImageFileFormat == ".pdf":
                    if heiImage.mode != "RGB":
                        heiImage = heiImage.convert("RGB")
                    savingArguments["quality"] = 95
                heiImage.save(newImagePath, **savingArguments)
                print(f"Converted {oneImage} into {os.path.basename(newImagePath)}")

        #for png
        if fileExtension == ".png":
            if targetImageFileFormat == ".png":
                continue
            elif targetImageFileFormat == ".jpeg" or targetImageFileFormat == ".jpg" or targetImageFileFormat == ".pdf":
                pngImage = Image.open(inputPath)
                rgbPNGImage = pngImage.convert("RGB")
                rgbPNGImage.save(newImagePath)
                print(f"Converted {oneImage} into {os.path.basename(newImagePath)}")

        #for jpeg or jpg
        if fileExtension == ".jpeg" or fileExtension == ".jpg":
            if targetImageFileFormat == ".jpeg" or targetImageFileFormat == ".jpg":
                continue

            elif targetImageFileFormat == ".png" or targetImageFileFormat == ".pdf":
                jpgImage = Image.open(inputPath)
                jpgImage.save(newImagePath)
                print(f"Converted {oneImage} into {os.path.basename(newImagePath)}")
    

if __name__ == "__main__":
    inputDirectory = "/Users/Jerry/Desktop/BasicToolsProject/BasicToolsTestFiles/testPhoto"
    outputDirectory = "/Users/Jerry/Desktop/BasicToolsProject/BasicToolsTestFiles/testPhoto"
    targetFormat = ".pdf" #only use ".jpeg.", ".jpg", ".png", or ".pdf"

    imageConverter(inputDirectory, outputDirectory, targetFormat)